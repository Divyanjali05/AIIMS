import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import {
  UserProfile,
  AcademicProfile,
  EntrepreneurProfile,
  UserToolItem,
  TaskCategory,
  ToolFamiliarity,
  SolvedWorkflow,
  UserProject,
  AudienceMode,
  FocusSessionConfig,
  ActiveFocusSessionState,
  FocusSessionRecord,
  PersistentAILearnerProfile,
} from '../types';
import { apiClient, apiFetch, getApiBaseUrl, setAuthToken } from '../api/client';
import { buildWritableLearnerStatePayload } from '../utils/learnerStateSync';
import { evaluateAssessment, AssessmentEvaluationResult } from '../services/assessmentScoring';
import { playSessionCompleteSound, playBreakCompleteSound } from '../utils/focusAudio';
import { sendFocusNotification } from '../utils/focusNotifications';
import { ENTREPRENEUR_MODE_ENABLED } from '../config/appConfig';

export interface CreditTransactionItem {
  id: string;
  description: string;
  amount: number;
  type: 'EARN' | 'SPEND';
  timestamp: string;
  actionKey?: string;
}

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  timestamp: string;
  targetTab: string;
  read: boolean;
}

export const resolveAudienceMode = (savedMode?: any, primaryGoal?: string): AudienceMode => {
  if (!ENTREPRENEUR_MODE_ENABLED) {
    return 'student';
  }
  if (savedMode === 'student' || savedMode === 'entrepreneur') {
    return savedMode;
  }
  if (primaryGoal === 'ENTREPRENEURSHIP') {
    return 'entrepreneur';
  }
  return 'student';
};

export interface LearnerState {
  profile: UserProfile;
  // Academic identity (separate from learner state — set at registration)
  academicProfile?: AcademicProfile;
  // Entrepreneur identity (set at registration for entrepreneur track)
  entrepreneurProfile?: EntrepreneurProfile;
  assessment: {
    status: 'not_started' | 'in_progress' | 'completed';
    answers: Record<number, any>;
    currentQuestionIndex: number;
    completedAt: string | null;
    rewardClaimed: boolean;
    scores: {
      usageFrequency: number;
      evaluationCapability: number;
      workflowDesign: number;
      strategicVision: number;
      mentorshipReadiness: number;
    };
    evaluationResult?: AssessmentEvaluationResult;
  };
  analysis: {
    status: 'locked' | 'unlocked' | 'viewed' | 'generated';
    topCapability: string;
    growthArea: string;
    aiProfile?: PersistentAILearnerProfile;
    history?: PersistentAILearnerProfile[];
    lastGeneratedAt?: string | null;
  };
  clarity: {
    status: 'locked' | 'unlocked' | 'in_progress' | 'completed';
    selectedAreas: string[];
    selectedTopic: string | null;
    completedTopics: string[];
    reflections: Record<string, string>;
    taskScores?: Record<
      string,
      Record<
        string,
        {
          score: number;
          output: string;
          userPrompt: string;
          breakdown?: {
            clarity: number;
            constraints: number;
            structure: number;
            reliability: number;
          };
          grade?: string;
          strengths?: string[];
          gaps?: string[];
          tip?: string;
          completedAt?: string;
        }
      >
    >;
  };
  focus: {
    status: 'locked' | 'unlocked' | 'active' | 'completed';
    selectedTrack: string | null;
    history: string[];
    activatedAt: string | null;
    sessionConfig?: FocusSessionConfig;
    activeSession?: ActiveFocusSessionState | null;
    sessionHistory?: FocusSessionRecord[];
  };
  radar: {
    status: 'locked' | 'available';
    investigatedSignalIds: string[];
    savedSignalIds: string[];
    dismissedSignalIds: string[];
    lastViewedRadar: string | null;
    radarProgress: number;
  };
  investigation: {
    status: 'locked' | 'available' | 'completed';
    selectedSignalId: string | null;
    userNotes: Record<string, string>;
  };
  relevance: {
    status: 'locked' | 'unlocked' | 'completed';
  };
  credits: {
    balance: number;
    transactions: CreditTransactionItem[];
    claimedActions: string[];
  };
  notifications: AppNotification[];
  aiWallet: {
    userTools: UserToolItem[];
    dismissedRecommendations: string[];
    audienceMode?: AudienceMode;
  };
  solver?: {
    latestWorkflow: SolvedWorkflow | null;
    history: SolvedWorkflow[];
  };
  build?: {
    projects: UserProject[];
    activeProjectId: string | null;
  };
  radarOpportunityContext?: {
    activeSignalId: string | null;
    opportunityTitle?: string;
    opportunityDesc?: string;
    passedContext?: any;
  };
}

const initialLearnerState: LearnerState = {
  profile: {
    id: '',
    name: '',
    email: '',
    role: 'learner',
    targetGoal: 'Explore AI Architectures & Intelligence',
    stage: 'Knowing',
    xpPoints: 0,
    aiimsCredits: 500,
  },
  academicProfile: undefined,
  assessment: {
    status: 'not_started',
    answers: {},
    currentQuestionIndex: 0,
    completedAt: null,
    rewardClaimed: false,
    scores: {
      usageFrequency: 0,
      evaluationCapability: 0,
      workflowDesign: 0,
      strategicVision: 0,
      mentorshipReadiness: 0,
    },
  },
  analysis: {
    status: 'locked',
    topCapability: 'AI Evaluation & Critical Assessment',
    growthArea: 'AI Workflow Design',
  },
  clarity: {
    status: 'locked',
    selectedAreas: [],
    selectedTopic: null,
    completedTopics: [],
    reflections: {},
    taskScores: {},
  },
  focus: {
    status: 'locked',
    selectedTrack: null,
    history: [],
    activatedAt: null,
    sessionConfig: {
      focusDurationMinutes: 25,
      breakDurationMinutes: 5,
      enableLongBreak: true,
      longBreakDurationMinutes: 15,
      longBreakInterval: 4,
      soundEnabled: true,
    },
    activeSession: null,
    sessionHistory: [],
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
    transactions: [
      {
        id: 'tx-welcome-01',
        description: 'Account Welcome Bonus',
        amount: 500,
        type: 'EARN',
        timestamp: 'Just now',
        actionKey: 'WELCOME_BONUS',
      },
    ],
    claimedActions: ['WELCOME_BONUS'],
  },
  notifications: [
    {
      id: 'notif-welcome-1',
      title: 'Welcome to AIIMS',
      message:
        'Your AI journey starts here. Discover your AI profile by taking your baseline assessment.',
      timestamp: 'Just now',
      targetTab: 'assessment',
      read: false,
    },
  ],
  aiWallet: {
    userTools: [
      {
        toolId: 'tool-chatgpt',
        addedAt: '2026-08-10',
        familiarity: 'proficient',
        userNotes: 'Used daily for quick prompt queries and document drafting.',
        primaryCategory: 'Reasoning & Writing',
        customTags: ['daily-driver'],
      },
      {
        toolId: 'tool-copilot',
        addedAt: '2026-08-20',
        familiarity: 'practicing',
        userNotes: 'Used in VS Code for autocomplete.',
        primaryCategory: 'Agentic Coding',
        customTags: ['coding'],
      },
    ],
    dismissedRecommendations: [],
    audienceMode: 'student',
  },
  solver: {
    latestWorkflow: null,
    history: [],
  },
  build: {
    projects: [],
    activeProjectId: null,
  },
};

/**
 * Full registration data payload — covers all 3 steps:
 * Step 1: Account (name, email, password)
 * Step 2: Academics (institute, stream, program, specialization, year, cohort)
 * Step 3: AI Context (familiarity, usage contexts, primary goal)
 */
export interface RegistrationPayload {
  // Step 1: Account
  name: string;
  email: string;
  password: string;
  confirmPassword?: string;
  track: 'Student' | 'Entrepreneur';
  educationCategory?: string;
  // Step 2: Academics (Student track)
  instituteId?: string;
  instituteName?: string;
  stream?: string;
  streamSubCategory?: string;
  educationLevel?: string;
  programId?: string;
  programName?: string;
  specializationId?: string;
  specializationName?: string;
  yearOfStudy?: number;
  admissionYear?: number;
  expectedGraduationYear?: number;
  // Step 2: Venture Profile (Entrepreneur track)
  ventureName?: string;
  industry?: string;
  problemStatement?: string;
  ventureStage?: string;
  // Step 3: Goals & Support
  skillsToDevelop?: string[];
  businessChallenges?: string[];
  preferredSupport?: string[];
  aiFamiliarity?: string;
  aiUsageContexts?: string[];
  primaryGoal?: string;
}

interface LearnerContextType {
  state: LearnerState;
  saveAssessmentAnswer: (questionId: number, value: any) => void;
  setQuestionIndex: (index: number) => void;
  completeAssessment: () => void;
  unlockAnalysis: () => void;
  viewAnalysis: () => void;
  generateAIProfile: (
    idempotencyKey?: string
  ) => Promise<{ success: boolean; profile?: PersistentAILearnerProfile; error?: string }>;
  refreshAIProfile: () => Promise<void>;
  selectClarityArea: (areaName: string) => void;
  setClarityTopic: (topicName: string | null) => void;
  saveClarityReflection: (topicName: string, text: string) => void;
  completeClarityTopic: (topicName: string) => void;
  saveClarityTaskResult: (
    topicName: string,
    difficulty: 'easy' | 'medium' | 'advanced',
    result: any
  ) => void;
  refreshLearnerState: () => Promise<void>;
  completeFocusTask: (questionId: string, trackTitle?: string) => void;
  selectFocusTrack: (trackName: string) => void;
  changeFocusTrack: (newTrackName: string) => void;
  clearFocusSelection: () => void;
  updateFocusSessionConfig: (config: Partial<FocusSessionConfig>) => void;
  startFocusSession: (params?: {
    trackTitle?: string;
    intention?: string;
    customFocusMinutes?: number;
    customBreakMinutes?: number;
  }) => boolean;
  pauseFocusSession: () => void;
  resumeFocusSession: () => void;
  completeFocusPeriod: () => void;
  startBreakPeriod: (forceLongBreak?: boolean) => void;
  skipBreakPeriod: () => void;
  endFocusSession: (saveAsAbandoned?: boolean) => void;
  clearFocusSessionHistory: () => void;
  investigateSignal: (signalId: string, notes?: string, serverRes?: any) => void;
  completeRelevance: (signalId?: string) => void;
  toggleSaveSignal: (signalId: string) => void;
  dismissSignal: (signalId: string) => void;
  awardCredits: (amount: number, description: string, actionKey?: string) => void;
  refreshCredits: () => Promise<void>;
  setAuthoritativeBalance: (balance: number, transactions?: CreditTransactionItem[]) => void;
  setAudienceMode: (mode: AudienceMode) => void;
  addToolToWallet: (
    toolId: string,
    primaryCategory: TaskCategory,
    familiarity?: ToolFamiliarity,
    userNotes?: string
  ) => void;
  addMultipleToolsToWallet: (tools: UserToolItem[]) => void;
  removeToolFromWallet: (toolId: string) => void;
  updateToolFamiliarity: (toolId: string, familiarity: ToolFamiliarity, userNotes?: string) => void;
  dismissRecommendation: (recommendationId: string) => void;
  saveSolvedWorkflow: (workflow: Omit<SolvedWorkflow, 'id' | 'createdAt'>) => void;
  saveUserProject: (project: Omit<UserProject, 'id' | 'createdAt'>) => void;
  setRadarOpportunityContext: (
    ctx: {
      activeSignalId: string;
      opportunityTitle?: string;
      opportunityDesc?: string;
      passedContext?: any;
    } | null
  ) => void;
  isAuthenticated: boolean;
  isAuthLoading: boolean;
  login: (
    email: string,
    password: string
  ) => Promise<{
    success: boolean;
    user?: any;
    error?: string;
    totpRequired?: boolean;
    otpRequired?: boolean;
    challengeId?: string;
    maskedEmail?: string;
    expiresInSeconds?: number;
    resendCooldownSeconds?: number;
    userId?: string;
    role?: string;
  }>;
  verifyTotp: (
    userId: string,
    code: string,
    isBackupCode?: boolean
  ) => Promise<{ success: boolean; user?: any; error?: string; warning?: string }>;
  verifyEmailOtp: (
    challengeId: string,
    otp: string
  ) => Promise<{ success: boolean; user?: any; role?: string; error?: string }>;
  resendEmailOtp: (challengeId: string) => Promise<{
    success: boolean;
    message?: string;
    error?: string;
    retryAfterSeconds?: number;
    expiresInSeconds?: number;
    resendCooldownSeconds?: number;
  }>;
  register: (
    data: RegistrationPayload
  ) => Promise<{ success: boolean; error?: string; code?: string; field?: string }>;
  logout: () => void;
  markNotificationRead: (id: string) => void;
  clearNotifications: () => void;
  resetState: () => void;
}

const LearnerContext = createContext<LearnerContextType | undefined>(undefined);

const LOCAL_STORAGE_KEY = 'aiims_learner_state_v3';

export const LearnerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isAuthLoading, setIsAuthLoading] = useState<boolean>(true);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const isHydratingRef = useRef<boolean>(true);
  const lastSyncedPayloadRef = useRef<string | null>(null);

  const [state, setState] = useState<LearnerState>(() => {
    try {
      // Try to load cached user-scoped state first
      const scopedByEmail = Object.keys(localStorage).find(
        (k) => k.startsWith('aiims_learner_state_') && !k.endsWith('_v3') && !k.endsWith('_v4')
      );
      if (scopedByEmail) {
        const scoped = localStorage.getItem(scopedByEmail);
        if (scoped) {
          const parsed = JSON.parse(scoped);
          const resolvedMode = resolveAudienceMode(
            parsed.aiWallet?.audienceMode,
            parsed.academicProfile?.primaryGoal || parsed.profile?.targetGoal
          );
          return {
            ...initialLearnerState,
            ...parsed,
            focus: {
              ...initialLearnerState.focus,
              ...(parsed.focus || {}),
            },
            aiWallet: {
              ...initialLearnerState.aiWallet,
              ...(parsed.aiWallet || {}),
              audienceMode: resolvedMode,
            },
          };
        }
      }
      const saved = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        // Only load if there's a real user (not the old hardcoded demo)
        if (parsed?.profile?.email && parsed.profile.email !== 'divya@example.com') {
          const resolvedMode = resolveAudienceMode(
            parsed.aiWallet?.audienceMode,
            parsed.academicProfile?.primaryGoal || parsed.profile?.targetGoal
          );
          return {
            ...initialLearnerState,
            ...parsed,
            focus: {
              ...initialLearnerState.focus,
              ...(parsed.focus || {}),
            },
            aiWallet: {
              ...initialLearnerState.aiWallet,
              ...(parsed.aiWallet || {}),
              audienceMode: resolvedMode,
            },
          };
        }
      }
    } catch (e) {
      console.error('Failed to load learner state from storage', e);
    }
    return initialLearnerState;
  });

  // Restore session on mount via /auth/me endpoint using httpOnly cookie or mobile bearer token
  useEffect(() => {
    let isMounted = true;
    isHydratingRef.current = true;
    apiClient
      .getMe()
      .then(async (res) => {
        if (!isMounted) return;
        if (res?.user || res?.id || res?.email) {
          setIsAuthenticated(true);
          try {
            const stateRes = await apiClient.getLearnerState();
            if (isMounted && stateRes?.success && stateRes?.state) {
              const loaded = stateRes.state;
              if (loaded.profile && loaded.credits) {
                loaded.credits.balance = loaded.profile.aiimsCredits;
              }
              lastSyncedPayloadRef.current = JSON.stringify(
                buildWritableLearnerStatePayload(loaded)
              );
              setState(loaded);
            } else if (isMounted && res.state) {
              lastSyncedPayloadRef.current = JSON.stringify(
                buildWritableLearnerStatePayload(res.state)
              );
              setState(res.state);
            }
          } catch (stateErr) {
            console.warn(
              'Network issue fetching live state, preserving restored session:',
              stateErr
            );
            if (isMounted && res.state) {
              lastSyncedPayloadRef.current = JSON.stringify(
                buildWritableLearnerStatePayload(res.state)
              );
              setState(res.state);
            }
          }
        } else {
          setIsAuthenticated(false);
        }
      })
      .catch((err) => {
        console.warn('Session check failed or unauthenticated:', err);
        if (isMounted) {
          setIsAuthenticated(false);
        }
      })
      .finally(() => {
        if (isMounted) {
          isHydratingRef.current = false;
          setIsAuthLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, []);

  // Sync state to scoped localStorage and PostgreSQL on updates
  useEffect(() => {
    if (!state.profile?.email) return;

    try {
      // Scope localStorage key to user email (prevents cross-user state bleed)
      const scopedKey = `aiims_learner_state_${state.profile.email.toLowerCase()}`;
      localStorage.setItem(scopedKey, JSON.stringify(state));
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      console.error('Failed to save learner state to localStorage', e);
    }

    // Auto-sync writable fields to database if authenticated and not hydrating
    if (isAuthenticated && !isHydratingRef.current) {
      const writablePayload = buildWritableLearnerStatePayload(state);
      const serializedPayload = JSON.stringify(writablePayload);
      if (serializedPayload === lastSyncedPayloadRef.current) {
        return;
      }

      const timer = setTimeout(() => {
        apiClient
          .syncLearnerState(writablePayload)
          .then((res) => {
            if (res && res.success) {
              lastSyncedPayloadRef.current = serializedPayload;
            }
          })
          .catch((err) => {
            console.warn('Background database sync warning:', err);
          });
      }, 800);

      return () => clearTimeout(timer);
    }
  }, [state, isAuthenticated]);

  // Reliable Timer Heartbeat & Background-Sleep Synchronizer (Phase 6C)
  // Uses persisted target epoch ms timestamps rather than simple setInterval decrements.
  useEffect(() => {
    const checkTimerSync = () => {
      setState((prev) => {
        const active = prev.focus?.activeSession;
        if (!active || (active.sessionState !== 'focusing' && active.sessionState !== 'break')) {
          return prev;
        }

        if (!active.targetEndTime) {
          return prev;
        }

        const now = Date.now();
        const msRemaining = active.targetEndTime - now;

        // Has period elapsed?
        if (msRemaining <= 0) {
          if (active.periodType === 'focus') {
            const accumulated = active.totalPeriodSeconds;
            const newCycles = active.completedCycles + 1;
            const record: FocusSessionRecord = {
              id: active.id,
              trackTitle: active.trackTitle,
              intention: active.intention,
              focusDurationMinutes: Math.round(active.totalPeriodSeconds / 60),
              actualFocusSeconds: accumulated,
              breakDurationMinutes: active.config.breakDurationMinutes,
              startedAt: new Date(active.sessionStartEpoch).toISOString(),
              completedAt: new Date().toISOString(),
              status: 'completed',
              cyclesCompleted: newCycles,
            };

            playSessionCompleteSound(active.config.soundEnabled);
            sendFocusNotification(
              'Focus Period Completed!',
              `Great job! You finished ${Math.round(active.totalPeriodSeconds / 60)} minutes of focus on ${active.trackTitle}.`
            );

            const prevHistory = prev.focus.sessionHistory || [];
            // Prevent duplicate completion records
            const alreadyLogged = prevHistory.some(
              (r) => r.id === active.id && r.cyclesCompleted === newCycles
            );
            const updatedHistory = alreadyLogged ? prevHistory : [record, ...prevHistory];

            return {
              ...prev,
              focus: {
                ...prev.focus,
                activeSession: {
                  ...active,
                  sessionState: 'completed',
                  remainingSeconds: 0,
                  targetEndTime: null,
                  completedCycles: newCycles,
                  accumulatedFocusSeconds: accumulated,
                },
                sessionHistory: updatedHistory,
              },
            };
          } else {
            // Break period finished
            playBreakCompleteSound(active.config.soundEnabled);
            sendFocusNotification(
              'Break Finished!',
              'Your break has ended. Ready to start your next focus session?'
            );

            return {
              ...prev,
              focus: {
                ...prev.focus,
                activeSession: {
                  ...active,
                  sessionState: 'idle',
                  remainingSeconds: 0,
                  targetEndTime: null,
                },
              },
            };
          }
        } else {
          // Period still running: sync remainingSeconds accurately
          const remainingSec = Math.max(0, Math.ceil(msRemaining / 1000));
          if (remainingSec === active.remainingSeconds) {
            return prev;
          }
          const elapsed =
            active.periodType === 'focus'
              ? Math.max(0, active.totalPeriodSeconds - remainingSec)
              : 0;
          const newAccumulated =
            active.periodType === 'focus'
              ? Math.max(active.accumulatedFocusSeconds, elapsed)
              : active.accumulatedFocusSeconds;

          return {
            ...prev,
            focus: {
              ...prev.focus,
              activeSession: {
                ...active,
                remainingSeconds: remainingSec,
                accumulatedFocusSeconds: newAccumulated,
              },
            },
          };
        }
      });
    };

    const interval = setInterval(checkTimerSync, 500);

    const handleVisibilityOrFocus = () => {
      checkTimerSync();
    };

    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, []);

  const saveAssessmentAnswer = (questionId: number, value: any) => {
    setState((prev) => ({
      ...prev,
      assessment: {
        ...prev.assessment,
        status: prev.assessment.status === 'completed' ? 'completed' : 'in_progress',
        answers: {
          ...prev.assessment.answers,
          [questionId]: value,
        },
      },
    }));
  };

  const setQuestionIndex = (index: number) => {
    setState((prev) => ({
      ...prev,
      assessment: {
        ...prev.assessment,
        currentQuestionIndex: index,
      },
    }));
  };

  // Dynamic Score Calculation from 25 Questions via Assessment Scoring Engine
  const calculateScoresFromAnswers = (
    answers: Record<number, any>
  ): {
    scores: {
      usageFrequency: number;
      evaluationCapability: number;
      workflowDesign: number;
      strategicVision: number;
      mentorshipReadiness: number;
    };
    topCapability: string;
    growthArea: string;
    evaluationResult: AssessmentEvaluationResult;
  } => {
    const result = evaluateAssessment(answers);

    return {
      scores: result.legacyScores,
      topCapability: result.strongestSkill.name,
      growthArea: result.roomToGrow.name,
      evaluationResult: result,
    };
  };

  const completeAssessment = async () => {
    const nowStr = new Date().toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
    const actionKey = 'ASSESSMENT_COMPLETION';

    let serverEvaluationResult: AssessmentEvaluationResult | undefined;
    let serverUpdatedBalance: number | undefined;
    let chargedCredits = 100;
    let bonusEarned = 0;

    const serverRes = await apiClient.submitAssessment(state.assessment.answers || {});
    if (serverRes?.error) {
      throw new Error(serverRes.error);
    }
    if (serverRes?.evaluationResult) {
      serverEvaluationResult = serverRes.evaluationResult;
    }
    if (typeof serverRes?.updatedBalance === 'number') {
      serverUpdatedBalance = serverRes.updatedBalance;
    }
    if (typeof serverRes?.chargedCredits === 'number') {
      chargedCredits = serverRes.chargedCredits;
    }
    if (typeof serverRes?.bonusEarned === 'number') {
      bonusEarned = serverRes.bonusEarned;
    }

    setState((prev) => {
      if (
        prev.assessment.status === 'completed' ||
        prev.credits.claimedActions.includes(actionKey)
      ) {
        return prev; // Idempotent check
      }

      const calculated = calculateScoresFromAnswers(prev.assessment.answers || {});
      const finalEvalResult = serverEvaluationResult || calculated.evaluationResult;
      const newBalance =
        typeof serverUpdatedBalance === 'number'
          ? serverUpdatedBalance
          : Math.max(0, prev.credits.balance - chargedCredits + bonusEarned);

      const generatedTransactions: CreditTransactionItem[] = [];
      if (chargedCredits > 0) {
        generatedTransactions.push({
          id: `tx-assessment-fee-${Date.now()}`,
          description: 'Assessment Submission Fee (-100 AC)',
          amount: chargedCredits,
          type: 'SPEND',
          timestamp: nowStr,
          actionKey: `${actionKey}_FEE`,
        });
      }
      if (bonusEarned > 0) {
        generatedTransactions.push({
          id: `tx-assessment-bonus-${Date.now()}`,
          description: `Assessment High Score Bonus (+${bonusEarned} AC)`,
          amount: bonusEarned,
          type: 'EARN',
          timestamp: nowStr,
          actionKey: `${actionKey}_BONUS`,
        });
      }

      const newNotif: AppNotification = {
        id: `notif-assessment-${Date.now()}`,
        title: 'Assessment Complete',
        message: `You completed your AI baseline assessment! Your analysis is now unlocked.`,
        timestamp: 'Just now',
        targetTab: 'analysis',
        read: false,
      };

      return {
        ...prev,
        profile: {
          ...prev.profile,
          stage: 'Recognising',
          xpPoints: prev.profile.xpPoints + 100,
          aiimsCredits: newBalance,
        },
        assessment: {
          ...prev.assessment,
          status: 'completed',
          completedAt: nowStr,
          rewardClaimed:
            typeof serverRes?.rewardClaimed === 'boolean'
              ? serverRes.rewardClaimed
              : finalEvalResult.overallScore > 95 && bonusEarned > 0,
          scores: finalEvalResult.legacyScores,
          evaluationResult: finalEvalResult,
        },
        analysis: {
          status: 'unlocked',
          topCapability: finalEvalResult.strongestSkill.name,
          growthArea: finalEvalResult.roomToGrow.name,
        },
        clarity: {
          ...prev.clarity,
          status: 'unlocked',
          selectedAreas: [
            finalEvalResult.roomToGrow.name,
            'AI Workflow Design',
            'AI Agents & Autonomous Workflows',
          ],
        },
        focus: {
          ...prev.focus,
          status: 'unlocked',
          selectedTrack: null,
        },
        credits: {
          balance: newBalance,
          transactions: [...generatedTransactions, ...prev.credits.transactions],
          claimedActions: [...prev.credits.claimedActions, actionKey],
        },
        aiWallet: {
          ...prev.aiWallet,
          userTools:
            prev.aiWallet?.userTools && prev.aiWallet.userTools.length > 0
              ? prev.aiWallet.userTools
              : [
                  {
                    toolId: 'tool-chatgpt',
                    addedAt: nowStr,
                    familiarity: 'proficient',
                    primaryCategory: 'Reasoning & Writing',
                    userNotes: 'Auto-added from Assessment: Daily reasoning & prompt engineering',
                    customTags: ['assessment-baseline'],
                  },
                  {
                    toolId: 'tool-cursor',
                    addedAt: nowStr,
                    familiarity: 'practicing',
                    primaryCategory: 'Agentic Coding',
                    userNotes: 'Auto-added from Assessment: Matched Challenge 12 Prototype Prompt',
                    customTags: ['assessment-prompt'],
                  },
                  {
                    toolId: 'tool-claude',
                    addedAt: nowStr,
                    familiarity: 'practicing',
                    primaryCategory: 'Reasoning & Writing',
                    userNotes:
                      'Auto-added from Assessment: Matched Challenge 11 Architecture Prompt',
                    customTags: ['assessment-prompt'],
                  },
                ],
        },
        notifications: [newNotif, ...prev.notifications],
      };
    });
  };

  const unlockAnalysis = () => {
    setState((prev) => ({
      ...prev,
      analysis: { ...prev.analysis, status: 'unlocked' },
    }));
  };

  const viewAnalysis = useCallback(() => {
    setState((prev) => ({
      ...prev,
      analysis: {
        ...prev.analysis,
        status: prev.analysis.status === 'generated' ? 'generated' : 'viewed',
      },
      clarity: {
        ...prev.clarity,
        status: prev.clarity.status === 'locked' ? 'unlocked' : prev.clarity.status,
      },
      focus: {
        ...prev.focus,
        status: prev.focus.status === 'locked' ? 'unlocked' : prev.focus.status,
      },
    }));
  }, []);

  const generateAIProfile = useCallback(
    async (
      idempotencyKey?: string
    ): Promise<{ success: boolean; profile?: PersistentAILearnerProfile; error?: string }> => {
      try {
        const res = await apiClient.generateAiProfile(idempotencyKey);
        if (res && res.success && res.profile) {
          setState((prev) => {
            const newBal = typeof res.balance === 'number' ? res.balance : prev.credits.balance;
            const updatedTransactions: CreditTransactionItem[] = res.chargedFee
              ? [
                  {
                    id: `tx-profile-${Date.now()}`,
                    description: 'AI Profile Generation Fee (-50 AC)',
                    amount: 50,
                    type: 'SPEND',
                    timestamp: new Date().toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    }),
                    actionKey: 'AI_PROFILE',
                  },
                  ...prev.credits.transactions,
                ]
              : prev.credits.transactions;

            return {
              ...prev,
              credits: {
                ...prev.credits,
                balance: newBal,
                transactions: updatedTransactions,
              },
              profile: {
                ...prev.profile,
                aiimsCredits: newBal,
              },
              analysis: {
                ...prev.analysis,
                status: 'generated',
                topCapability: res.profile.strengths?.[0] || prev.analysis.topCapability,
                growthArea: res.profile.improvementAreas?.[0] || prev.analysis.growthArea,
                aiProfile: res.profile,
                lastGeneratedAt: res.profile.generatedAt,
              },
            };
          });
          return { success: true, profile: res.profile };
        }
        return { success: false, error: res?.error || 'Profile generation failed' };
      } catch (err: any) {
        return { success: false, error: err?.message || 'Network request failed' };
      }
    },
    []
  );

  const refreshAIProfile = useCallback(async () => {
    try {
      const res = await apiClient.getAiProfile();
      if (res && res.available && res.profile) {
        setState((prev) => ({
          ...prev,
          analysis: {
            ...prev.analysis,
            status: 'generated',
            aiProfile: res.profile,
            history: res.history,
            lastGeneratedAt: res.profile.generatedAt,
          },
        }));
      }
    } catch (err) {
      console.warn('Failed to refresh AI profile:', err);
    }
  }, []);

  const selectClarityArea = (areaName: string) => {
    setState((prev) => {
      const existing = prev.clarity.selectedAreas;
      const updated = existing.includes(areaName) ? existing : [areaName, ...existing];
      const isCompleted = prev.clarity.completedTopics.includes(areaName);
      return {
        ...prev,
        clarity: {
          ...prev.clarity,
          status: isCompleted ? 'completed' : 'in_progress',
          selectedAreas: updated,
          selectedTopic: areaName,
        },
      };
    });
  };

  const selectFocusTrack = (trackName: string) => {
    const nowStr = new Date().toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
    setState((prev) => {
      const prevHistory = prev.focus.history || [];
      const updatedHistory = prevHistory.includes(trackName)
        ? prevHistory
        : [trackName, ...prevHistory];
      return {
        ...prev,
        focus: {
          ...prev.focus,
          status: 'active',
          selectedTrack: trackName,
          history: updatedHistory,
          activatedAt: nowStr,
        },
        investigation: {
          ...prev.investigation,
          status: 'available',
        },
      };
    });
  };

  const changeFocusTrack = (newTrackName: string) => {
    const nowStr = new Date().toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
    setState((prev) => {
      const prevTrack = prev.focus.selectedTrack;
      const prevHistory = prev.focus.history || [];
      const updatedHistory = [...prevHistory];
      if (prevTrack && !updatedHistory.includes(prevTrack)) {
        updatedHistory.unshift(prevTrack);
      }
      if (!updatedHistory.includes(newTrackName)) {
        updatedHistory.unshift(newTrackName);
      }
      return {
        ...prev,
        focus: {
          ...prev.focus,
          status: 'active',
          selectedTrack: newTrackName,
          history: updatedHistory,
          activatedAt: nowStr,
        },
      };
    });
  };

  const clearFocusSelection = () => {
    setState((prev) => ({
      ...prev,
      focus: {
        ...prev.focus,
        status: prev.focus.status === 'locked' ? 'locked' : 'unlocked',
      },
    }));
  };

  const refreshLearnerState = useCallback(async () => {
    try {
      const stateRes = await apiClient.getLearnerState();
      if (stateRes?.success && stateRes?.state) {
        const loaded = stateRes.state;
        if (loaded.profile && loaded.credits) {
          loaded.credits.balance = loaded.profile.aiimsCredits;
        }
        lastSyncedPayloadRef.current = JSON.stringify(buildWritableLearnerStatePayload(loaded));
        setState(loaded);
      }
    } catch (err) {
      console.warn('[LearnerContext] Failed to refresh learner state:', err);
    }
  }, []);

  const completeFocusTask = useCallback((questionId: string, trackTitle?: string) => {
    setState((prev) => {
      const prevFocus = prev.focus || {};
      const prevCompleted = ((prevFocus as any).completedQuestionIds || []) as string[];
      const updatedCompleted = prevCompleted.includes(questionId)
        ? prevCompleted
        : [...prevCompleted, questionId];
      const prevTopCompleted = ((prev as any).completedQuestionIds || []) as string[];
      const updatedTopCompleted = prevTopCompleted.includes(questionId)
        ? prevTopCompleted
        : [...prevTopCompleted, questionId];

      return {
        ...prev,
        completedQuestionIds: updatedTopCompleted,
        focus: {
          ...prevFocus,
          status: 'completed',
          selectedTrack: trackTitle || prevFocus.selectedTrack || 'AI Workflow Design',
          completedQuestionIds: updatedCompleted,
        },
      } as LearnerState;
    });
  }, []);

  // ==========================================
  // FOCUS SESSION MANAGEMENT (Phase 6C)
  // ==========================================

  const updateFocusSessionConfig = (newConfig: Partial<FocusSessionConfig>) => {
    let effectiveConfigToSync: FocusSessionConfig | null = null;

    setState((prev) => {
      const currentConfig = prev.focus.sessionConfig || {
        focusDurationMinutes: 25,
        breakDurationMinutes: 5,
        enableLongBreak: true,
        longBreakDurationMinutes: 15,
        longBreakInterval: 4,
        soundEnabled: true,
      };

      const updated = {
        ...currentConfig,
        ...newConfig,
      };

      const parsedFocus = Number(updated.focusDurationMinutes);
      updated.focusDurationMinutes = isNaN(parsedFocus)
        ? 25
        : Math.max(1, Math.min(180, parsedFocus));

      const parsedBreak = Number(updated.breakDurationMinutes);
      updated.breakDurationMinutes = isNaN(parsedBreak)
        ? 5
        : Math.max(1, Math.min(60, parsedBreak));

      const parsedLongBreak = Number(updated.longBreakDurationMinutes);
      updated.longBreakDurationMinutes = isNaN(parsedLongBreak)
        ? 15
        : Math.max(1, Math.min(60, parsedLongBreak));

      const parsedInterval = Number(updated.longBreakInterval);
      updated.longBreakInterval = isNaN(parsedInterval)
        ? 4
        : Math.max(1, Math.min(12, parsedInterval));

      effectiveConfigToSync = updated;

      return {
        ...prev,
        focus: {
          ...prev.focus,
          sessionConfig: updated,
          activeSession: prev.focus.activeSession
            ? {
                ...prev.focus.activeSession,
                config: updated,
              }
            : prev.focus.activeSession,
        },
      };
    });

    if (effectiveConfigToSync) {
      apiClient
        .updateFocusConfig(effectiveConfigToSync)
        .catch((err) => console.warn('[Focus] Error syncing config:', err));
    }
  };

  const startFocusSession = (params?: {
    trackTitle?: string;
    intention?: string;
    customFocusMinutes?: number;
    customBreakMinutes?: number;
  }): boolean => {
    let started = false;

    setState((prev) => {
      // Guard against starting if session is currently active
      if (
        prev.focus.activeSession &&
        (prev.focus.activeSession.sessionState === 'focusing' ||
          prev.focus.activeSession.sessionState === 'paused' ||
          prev.focus.activeSession.sessionState === 'break')
      ) {
        return prev;
      }

      const config = prev.focus.sessionConfig || {
        focusDurationMinutes: 25,
        breakDurationMinutes: 5,
        enableLongBreak: true,
        longBreakDurationMinutes: 15,
        longBreakInterval: 4,
        soundEnabled: true,
      };

      const parsedCustomFocus =
        params?.customFocusMinutes !== undefined ? Number(params.customFocusMinutes) : NaN;
      const focusMinutes = !isNaN(parsedCustomFocus)
        ? Math.max(1, Math.min(180, parsedCustomFocus))
        : config.focusDurationMinutes;

      const parsedCustomBreak =
        params?.customBreakMinutes !== undefined ? Number(params.customBreakMinutes) : NaN;
      const breakMinutes = !isNaN(parsedCustomBreak)
        ? Math.max(1, Math.min(60, parsedCustomBreak))
        : config.breakDurationMinutes;

      const effectiveConfig: FocusSessionConfig = {
        ...config,
        focusDurationMinutes: focusMinutes,
        breakDurationMinutes: breakMinutes,
      };

      const track = params?.trackTitle?.trim() || prev.focus.selectedTrack || 'AI Workflow Design';
      const durationSeconds = focusMinutes * 60;
      const now = Date.now();
      const targetEndTime = now + durationSeconds * 1000;

      const newSession: ActiveFocusSessionState = {
        id: `foc-sess-${now}`,
        trackTitle: track,
        intention: params?.intention?.trim() || '',
        sessionState: 'focusing',
        periodType: 'focus',
        targetEndTime,
        totalPeriodSeconds: durationSeconds,
        remainingSeconds: durationSeconds,
        pausedAt: null,
        accumulatedFocusSeconds: 0,
        sessionStartEpoch: now,
        completedCycles: 0,
        config: effectiveConfig,
      };

      started = true;

      return {
        ...prev,
        focus: {
          ...prev.focus,
          status: 'active',
          selectedTrack: track,
          activeSession: newSession,
        },
      };
    });

    if (started) {
      apiClient
        .startFocusSession({
          trackTitle: params?.trackTitle,
          intention: params?.intention,
          focusDurationMinutes: params?.customFocusMinutes,
          breakDurationMinutes: params?.customBreakMinutes,
        })
        .then((res) => {
          if (res?.success && res.session?.sessionId) {
            setState((prev) => {
              if (!prev.focus.activeSession) return prev;
              return {
                ...prev,
                focus: {
                  ...prev.focus,
                  activeSession: {
                    ...prev.focus.activeSession,
                    id: res.session.sessionId,
                  },
                },
              };
            });
          }
        })
        .catch((err) => console.warn('[Focus] Failed to sync session start:', err));
    }

    return started;
  };

  const pauseFocusSession = () => {
    setState((prev) => {
      const active = prev.focus.activeSession;
      if (!active || (active.sessionState !== 'focusing' && active.sessionState !== 'break')) {
        return prev;
      }

      const now = Date.now();
      const remainingSeconds = active.targetEndTime
        ? Math.max(0, Math.ceil((active.targetEndTime - now) / 1000))
        : active.remainingSeconds;

      const elapsed =
        active.periodType === 'focus'
          ? Math.max(0, active.totalPeriodSeconds - remainingSeconds)
          : 0;
      const newAccumulated =
        active.periodType === 'focus'
          ? Math.max(active.accumulatedFocusSeconds, elapsed)
          : active.accumulatedFocusSeconds;

      return {
        ...prev,
        focus: {
          ...prev.focus,
          activeSession: {
            ...active,
            sessionState: 'paused',
            remainingSeconds,
            targetEndTime: null,
            pausedAt: now,
            accumulatedFocusSeconds: newAccumulated,
          },
        },
      };
    });

    apiClient.pauseFocusSession().catch((err) => console.warn('[Focus] Pause sync error:', err));
  };

  const resumeFocusSession = () => {
    setState((prev) => {
      const active = prev.focus.activeSession;
      if (!active || active.sessionState !== 'paused') {
        return prev;
      }

      const now = Date.now();
      const targetEndTime = now + active.remainingSeconds * 1000;

      return {
        ...prev,
        focus: {
          ...prev.focus,
          activeSession: {
            ...active,
            sessionState: active.periodType === 'focus' ? 'focusing' : 'break',
            targetEndTime,
            pausedAt: null,
          },
        },
      };
    });

    apiClient.resumeFocusSession().catch((err) => console.warn('[Focus] Resume sync error:', err));
  };

  const completeFocusPeriod = () => {
    setState((prev) => {
      const active = prev.focus.activeSession;
      if (!active) return prev;

      const newCycles = active.completedCycles + 1;
      const actualSeconds =
        active.periodType === 'focus'
          ? Math.max(
              active.accumulatedFocusSeconds,
              active.totalPeriodSeconds - active.remainingSeconds
            )
          : active.accumulatedFocusSeconds;

      const record: FocusSessionRecord = {
        id: active.id,
        trackTitle: active.trackTitle,
        intention: active.intention,
        focusDurationMinutes: Math.round(active.totalPeriodSeconds / 60),
        actualFocusSeconds: actualSeconds,
        breakDurationMinutes: active.config.breakDurationMinutes,
        startedAt: new Date(active.sessionStartEpoch).toISOString(),
        completedAt: new Date().toISOString(),
        status: 'completed',
        cyclesCompleted: newCycles,
      };

      playSessionCompleteSound(active.config.soundEnabled);
      sendFocusNotification(
        'Focus Period Completed!',
        `Great job! You finished ${Math.round(active.totalPeriodSeconds / 60)} minutes of focus on ${active.trackTitle}.`
      );

      const prevHistory = prev.focus.sessionHistory || [];
      const alreadyLogged = prevHistory.some(
        (r) => r.id === active.id && r.cyclesCompleted === newCycles
      );
      const updatedHistory = alreadyLogged ? prevHistory : [record, ...prevHistory];

      return {
        ...prev,
        focus: {
          ...prev.focus,
          activeSession: {
            ...active,
            sessionState: 'completed',
            remainingSeconds: 0,
            targetEndTime: null,
            completedCycles: newCycles,
            accumulatedFocusSeconds: actualSeconds,
          },
          sessionHistory: updatedHistory,
        },
      };
    });

    apiClient
      .completeFocusPeriod()
      .catch((err) => console.warn('[Focus] Complete sync error:', err));
  };

  const startBreakPeriod = (forceLongBreak?: boolean) => {
    setState((prev) => {
      const active = prev.focus.activeSession;
      if (!active) return prev;

      const isLong =
        forceLongBreak ||
        (active.config.enableLongBreak &&
          active.completedCycles > 0 &&
          active.completedCycles % active.config.longBreakInterval === 0);

      const breakMins = isLong
        ? active.config.longBreakDurationMinutes
        : active.config.breakDurationMinutes;
      const breakSecs = breakMins * 60;
      const now = Date.now();
      const targetEndTime = now + breakSecs * 1000;

      return {
        ...prev,
        focus: {
          ...prev.focus,
          activeSession: {
            ...active,
            sessionState: 'break',
            periodType: isLong ? 'long_break' : 'short_break',
            totalPeriodSeconds: breakSecs,
            remainingSeconds: breakSecs,
            targetEndTime,
            pausedAt: null,
          },
        },
      };
    });

    apiClient
      .startBreakPeriod({ forceLongBreak })
      .catch((err) => console.warn('[Focus] Break sync error:', err));
  };

  const skipBreakPeriod = () => {
    setState((prev) => {
      const active = prev.focus.activeSession;
      if (!active) return prev;

      const focusMins = active.config.focusDurationMinutes;
      const focusSecs = focusMins * 60;
      const now = Date.now();
      const targetEndTime = now + focusSecs * 1000;

      return {
        ...prev,
        focus: {
          ...prev.focus,
          activeSession: {
            ...active,
            sessionState: 'focusing',
            periodType: 'focus',
            totalPeriodSeconds: focusSecs,
            remainingSeconds: focusSecs,
            targetEndTime,
            pausedAt: null,
          },
        },
      };
    });

    apiClient
      .startFocusSession()
      .catch((err) => console.warn('[Focus] Skip break sync error:', err));
  };

  const endFocusSession = (saveAsAbandoned?: boolean) => {
    setState((prev) => {
      const active = prev.focus.activeSession;
      if (!active) return prev;

      let updatedHistory = prev.focus.sessionHistory || [];

      // Save partial session if user spent at least 30 seconds focused and it wasn't finished
      const shouldSaveAbandoned =
        (saveAsAbandoned ?? true) &&
        active.sessionState !== 'completed' &&
        active.accumulatedFocusSeconds >= 30;

      if (shouldSaveAbandoned) {
        const record: FocusSessionRecord = {
          id: active.id,
          trackTitle: active.trackTitle,
          intention: active.intention,
          focusDurationMinutes: Math.round(active.totalPeriodSeconds / 60),
          actualFocusSeconds: active.accumulatedFocusSeconds,
          breakDurationMinutes: active.config.breakDurationMinutes,
          startedAt: new Date(active.sessionStartEpoch).toISOString(),
          completedAt: new Date().toISOString(),
          status: 'abandoned',
          cyclesCompleted: active.completedCycles,
        };
        const alreadyLogged = updatedHistory.some(
          (r) => r.id === active.id && r.status === 'abandoned'
        );
        if (!alreadyLogged) {
          updatedHistory = [record, ...updatedHistory];
        }
      }

      return {
        ...prev,
        focus: {
          ...prev.focus,
          activeSession: null,
          sessionHistory: updatedHistory,
        },
      };
    });

    apiClient
      .abandonFocusSession()
      .catch((err) => console.warn('[Focus] Abandon sync error:', err));
  };

  const clearFocusSessionHistory = () => {
    setState((prev) => ({
      ...prev,
      focus: {
        ...prev.focus,
        sessionHistory: [],
      },
    }));
  };

  // Strictly Idempotent Investigation Reward Handling
  const investigateSignal = (signalId: string, notes?: string, serverRes?: any) => {
    const rewardAmount = 30;
    const actionKey = `INVESTIGATE_SIGNAL_${signalId}`;
    const nowStr = new Date().toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });

    setState((prev) => {
      const alreadyClaimed =
        prev.credits.claimedActions.includes(actionKey) ||
        prev.credits.claimedActions.includes(signalId);
      const newInvestigated = prev.radar.investigatedSignalIds.includes(signalId)
        ? prev.radar.investigatedSignalIds
        : [...prev.radar.investigatedSignalIds, signalId];

      if (alreadyClaimed || serverRes?.awarded === false) {
        const syncBalance =
          typeof serverRes?.newBalance === 'number' ? serverRes.newBalance : prev.credits.balance;
        return {
          ...prev,
          profile: { ...prev.profile, aiimsCredits: syncBalance },
          credits: { ...prev.credits, balance: syncBalance },
          radar: { ...prev.radar, investigatedSignalIds: newInvestigated },
          investigation: {
            ...prev.investigation,
            status: 'completed',
            selectedSignalId: signalId,
            userNotes: { ...prev.investigation.userNotes, ...(notes ? { [signalId]: notes } : {}) },
          },
          relevance: { ...prev.relevance, status: 'unlocked' },
        };
      }

      const newBalance =
        typeof serverRes?.newBalance === 'number'
          ? serverRes.newBalance
          : prev.credits.balance + rewardAmount;
      const newTx: CreditTransactionItem = {
        id: `tx-investigate-${Date.now()}`,
        description: `Signal Investigation Completed`,
        amount: rewardAmount,
        type: 'EARN',
        timestamp: nowStr,
        actionKey,
      };

      const newNotif: AppNotification = {
        id: `notif-investigate-${Date.now()}`,
        title: 'Signal Investigated',
        message: `You completed a signal investigation (+${rewardAmount} Credits)! AI Relevance map is now available.`,
        timestamp: 'Just now',
        targetTab: 'relevance',
        read: false,
      };

      return {
        ...prev,
        profile: { ...prev.profile, aiimsCredits: newBalance },
        radar: { ...prev.radar, investigatedSignalIds: newInvestigated },
        investigation: {
          ...prev.investigation,
          status: 'completed',
          selectedSignalId: signalId,
          userNotes: { ...prev.investigation.userNotes, ...(notes ? { [signalId]: notes } : {}) },
        },
        relevance: { ...prev.relevance, status: 'unlocked' },
        credits: {
          balance: newBalance,
          transactions: [newTx, ...prev.credits.transactions],
          claimedActions: [...prev.credits.claimedActions, actionKey, signalId],
        },
        notifications: [newNotif, ...prev.notifications],
      };
    });
  };

  const completeRelevance = useCallback((_signalId?: string) => {
    setState((prev) => ({
      ...prev,
      relevance: {
        ...prev.relevance,
        status: 'completed',
      },
    }));
  }, []);

  const toggleSaveSignal = (signalId: string) => {
    setState((prev) => {
      const saved = prev.radar?.savedSignalIds || [];
      const updated = saved.includes(signalId)
        ? saved.filter((id) => id !== signalId)
        : [...saved, signalId];
      return {
        ...prev,
        radar: {
          ...prev.radar,
          savedSignalIds: updated,
        },
      };
    });
  };

  const dismissSignal = (signalId: string) => {
    setState((prev) => ({
      ...prev,
      radar: {
        ...prev.radar,
        dismissedSignalIds: [...(prev.radar?.dismissedSignalIds || []), signalId],
      },
    }));
  };

  const refreshCredits = async () => {
    try {
      const res = await apiClient.getWallet();
      if (res && typeof res.balance === 'number') {
        setState((prev) => ({
          ...prev,
          profile: { ...prev.profile, aiimsCredits: res.balance },
          credits: {
            ...prev.credits,
            balance: res.balance,
            transactions: res.transactions || prev.credits.transactions,
          },
        }));
      }
    } catch (err) {
      console.warn('Failed to refresh authoritative credits balance from server:', err);
    }
  };

  const setAuthoritativeBalance = useCallback(
    (balance: number, transactions?: CreditTransactionItem[]) => {
      if (typeof balance === 'number' && !isNaN(balance)) {
        setState((prev) => ({
          ...prev,
          profile: { ...prev.profile, aiimsCredits: balance },
          credits: {
            ...prev.credits,
            balance: balance,
            transactions: transactions || prev.credits.transactions,
          },
        }));
      }
    },
    []
  );

  const awardCredits = (_amount: number, _description: string, _actionKey?: string) => {
    console.warn(
      '[SECURITY] Client-side credit manipulation is strictly disabled. Credits are managed exclusively by the authoritative server ledger.'
    );
    // Rehydrate authoritative balance from backend to ensure synchronization
    refreshCredits().catch(() => {});
  };

  const markNotificationRead = (id: string) => {
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
    }));
  };

  const clearNotifications = () => {
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => ({ ...n, read: true })),
    }));
  };

  const resetState = () => {
    lastSyncedPayloadRef.current = null;
    setState(initialLearnerState);
    localStorage.removeItem(LOCAL_STORAGE_KEY);
  };

  const setClarityTopic = (topicName: string | null) => {
    setState((prev) => ({
      ...prev,
      clarity: {
        ...prev.clarity,
        selectedTopic: topicName,
        status: topicName
          ? prev.clarity.completedTopics.includes(topicName)
            ? 'completed'
            : 'in_progress'
          : prev.clarity.status === 'locked'
            ? 'locked'
            : 'unlocked',
      },
    }));
  };

  const saveClarityReflection = (topicName: string, text: string) => {
    setState((prev) => ({
      ...prev,
      clarity: {
        ...prev.clarity,
        reflections: {
          ...prev.clarity.reflections,
          [topicName]: text,
        },
      },
    }));
  };

  const completeClarityTopic = (topicName: string) => {
    setState((prev) => {
      const updatedCompleted = prev.clarity.completedTopics.includes(topicName)
        ? prev.clarity.completedTopics
        : [...prev.clarity.completedTopics, topicName];

      return {
        ...prev,
        clarity: {
          ...prev.clarity,
          selectedTopic: topicName,
          completedTopics: updatedCompleted,
          status: 'completed',
        },
        focus: {
          ...prev.focus,
          status: prev.focus.status === 'locked' ? 'unlocked' : prev.focus.status,
        },
      };
    });
  };

  const saveClarityTaskResult = (
    topicName: string,
    difficulty: 'easy' | 'medium' | 'advanced',
    result: any
  ) => {
    // 1. Immediately record task execution in state
    setState((prev) => {
      const prevScores = prev.clarity.taskScores || {};
      const topicScores = prevScores[topicName] || {};
      const updatedTopicScores = {
        ...topicScores,
        [difficulty]: {
          ...result,
          completedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      };

      const updatedCompleted = prev.clarity.completedTopics.includes(topicName)
        ? prev.clarity.completedTopics
        : [...prev.clarity.completedTopics, topicName];

      return {
        ...prev,
        clarity: {
          ...prev.clarity,
          status: 'completed',
          selectedTopic: topicName,
          completedTopics: updatedCompleted,
          taskScores: {
            ...prevScores,
            [topicName]: updatedTopicScores,
          },
        },
        focus: {
          ...prev.focus,
          status: prev.focus.status === 'locked' ? 'unlocked' : prev.focus.status,
        },
      };
    });

    const taskId = `task-${difficulty}`;
    // 2. Sync to authoritative server endpoint
    apiClient
      .saveClarityTaskScore({
        topic: topicName,
        difficulty,
        taskId,
        score: result.score,
        userPrompt: result.userPrompt,
        output: result.output,
      })
      .then((serverRes) => {
        if (serverRes?.success) {
          setState((prev) => {
            const actionKey =
              serverRes.actionKey || `clarity::${topicName}::${difficulty}::${taskId}`;
            const isAlreadyClaimed = prev.credits.claimedActions.includes(actionKey);

            if (!serverRes.awarded || isAlreadyClaimed) {
              // Already awarded previously: synchronize authoritative balance without duplicate tx
              return {
                ...prev,
                profile: {
                  ...prev.profile,
                  xpPoints: serverRes.totalXP ?? prev.profile.xpPoints,
                  aiimsCredits: serverRes.totalCredits ?? prev.profile.aiimsCredits,
                },
                credits: {
                  ...prev.credits,
                  balance: serverRes.totalCredits ?? prev.credits.balance,
                  claimedActions: isAlreadyClaimed
                    ? prev.credits.claimedActions
                    : [...prev.credits.claimedActions, actionKey],
                },
              };
            }

            // First-time award from server
            const nowStr = new Date().toLocaleDateString('en-GB', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
            });
            const newTx: CreditTransactionItem = serverRes.transaction
              ? {
                  id: serverRes.transaction.id,
                  description: serverRes.transaction.description,
                  amount: serverRes.transaction.amount,
                  type: serverRes.transaction.type || 'EARN',
                  timestamp: serverRes.transaction.timestamp || nowStr,
                  actionKey,
                }
              : {
                  id: `tx-task-${Date.now()}`,
                  description: `Level 2 AI Task (${difficulty.toUpperCase()}): ${topicName} (+${serverRes.rewardCredits || 15} AC)`,
                  amount: serverRes.rewardCredits || 15,
                  type: 'EARN',
                  timestamp: nowStr,
                  actionKey,
                };

            return {
              ...prev,
              profile: {
                ...prev.profile,
                xpPoints: serverRes.totalXP ?? prev.profile.xpPoints + 50,
                aiimsCredits: serverRes.totalCredits ?? prev.profile.aiimsCredits + 15,
              },
              credits: {
                ...prev.credits,
                balance: serverRes.totalCredits ?? prev.credits.balance + 15,
                transactions: [newTx, ...prev.credits.transactions],
                claimedActions: [...prev.credits.claimedActions, actionKey],
              },
            };
          });
        }
      })
      .catch((err) => {
        console.warn(
          'Failed to sync task score to server, applying idempotent local fallback:',
          err
        );
        setState((prev) => {
          const actionKey = `clarity::${topicName}::${difficulty}::${taskId}`;
          if (prev.credits.claimedActions.includes(actionKey)) return prev;

          const rewardCredits = 15;
          const rewardXP = 50;
          const nowStr = new Date().toLocaleDateString('en-GB', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
          });
          const tx: CreditTransactionItem = {
            id: `tx-task-${Date.now()}`,
            description: `Level 2 AI Task (${difficulty.toUpperCase()}): ${topicName} (+${rewardCredits} AC)`,
            amount: rewardCredits,
            type: 'EARN',
            timestamp: nowStr,
            actionKey,
          };

          const newBal = prev.credits.balance + rewardCredits;
          return {
            ...prev,
            profile: {
              ...prev.profile,
              xpPoints: prev.profile.xpPoints + rewardXP,
              aiimsCredits: newBal,
            },
            credits: {
              ...prev.credits,
              balance: newBal,
              transactions: [tx, ...prev.credits.transactions],
              claimedActions: [...prev.credits.claimedActions, actionKey],
            },
          };
        });
      });
  };

  const login = async (
    email: string,
    password: string
  ): Promise<{
    success: boolean;
    user?: any;
    error?: string;
    totpRequired?: boolean;
    userId?: string;
    role?: string;
    otpRequired?: boolean;
    challengeId?: string;
    maskedEmail?: string;
    expiresInSeconds?: number;
    resendCooldownSeconds?: number;
  }> => {
    try {
      const res = await apiFetch(`${getApiBaseUrl()}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        return {
          success: false,
          error:
            data?.error ||
            (res.status === 429
              ? 'Too many login attempts. Please wait a moment before trying again.'
              : `Unable to connect to AIIMS server (HTTP ${res.status}). Please verify that the backend is running.`),
        };
      }
      if (!data) {
        return {
          success: false,
          error: 'Received empty response from server. Please verify backend connection.',
        };
      }
      // Staff accounts with 2FA enabled — return challenge without setting session
      if (data.totpRequired) {
        return { success: true, totpRequired: true, userId: data.userId, role: data.role };
      }
      // Email OTP required — return challenge metadata without setting session
      if (data.otpRequired) {
        return {
          success: true,
          otpRequired: true,
          challengeId: data.challengeId,
          maskedEmail: data.maskedEmail,
          expiresInSeconds: data.expiresInSeconds,
          resendCooldownSeconds: data.resendCooldownSeconds,
        };
      }
      if (data.token) {
        setAuthToken(data.token);
      }
      isHydratingRef.current = false;
      const userObj = data.user || data.state?.profile;
      if (data.state) {
        lastSyncedPayloadRef.current = JSON.stringify(buildWritableLearnerStatePayload(data.state));
        setIsAuthenticated(true);
        setState(data.state);
      } else if (data.user) {
        setIsAuthenticated(true);
        setState((prev) => ({
          ...prev,
          profile: {
            ...prev.profile,
            ...data.user,
          },
        }));
      } else {
        setIsAuthenticated(true);
      }
      return { success: true, user: userObj };
    } catch (err: any) {
      console.warn('Login network or runtime error:', err);
      const errMsg = String(err?.message || '');
      const isNetworkErr =
        errMsg.includes('Failed to fetch') ||
        errMsg.includes('Network') ||
        errMsg.includes('Connect') ||
        errMsg.includes('refused') ||
        errMsg.includes('CLEARTEXT') ||
        errMsg.includes('timed out') ||
        errMsg.includes('timeout') ||
        errMsg.includes('ECONNREFUSED') ||
        errMsg.includes('UnknownHost') ||
        errMsg.includes('Socket') ||
        errMsg.includes('Unexpected end of JSON input') ||
        errMsg.includes('JSON') ||
        err?.name === 'TypeError' ||
        err?.name === 'SyntaxError' ||
        err?.name === 'AbortError';
      return {
        success: false,
        error: isNetworkErr
          ? `Unable to connect to AIIMS server (${getApiBaseUrl()}). Please verify network connection.`
          : err?.message || "We couldn't sign you in right now. Please try again.",
      };
    }
  };

  const verifyTotp = async (
    userId: string,
    code: string,
    isBackupCode: boolean = false
  ): Promise<{ success: boolean; user?: any; error?: string; warning?: string }> => {
    try {
      const data = await apiClient.totpVerifyLogin(userId, code, isBackupCode);
      if (data.token) {
        setAuthToken(data.token);
      }
      if (data.error) {
        return { success: false, error: data.error };
      }
      const userObj = data.user || data.state?.profile;
      if (data.state) {
        lastSyncedPayloadRef.current = JSON.stringify(buildWritableLearnerStatePayload(data.state));
        setIsAuthenticated(true);
        setState(data.state);
      } else if (data.user) {
        setIsAuthenticated(true);
        setState((prev) => ({
          ...prev,
          profile: {
            ...prev.profile,
            ...data.user,
          },
        }));
      } else {
        setIsAuthenticated(true);
      }
      return { success: true, user: userObj, warning: data.warning };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || '2FA verification failed. Please try again.',
      };
    }
  };

  const verifyEmailOtp = async (
    challengeId: string,
    otp: string
  ): Promise<{ success: boolean; user?: any; role?: string; error?: string }> => {
    try {
      const data = await apiClient.verifyEmailOtp(challengeId, otp);
      if (data.token) {
        setAuthToken(data.token);
      }
      if (data.error) {
        return { success: false, error: data.error };
      }
      isHydratingRef.current = false;
      const userObj = data.user || data.state?.profile;
      if (data.state) {
        lastSyncedPayloadRef.current = JSON.stringify(buildWritableLearnerStatePayload(data.state));
        setIsAuthenticated(true);
        setState(data.state);
      } else if (data.user) {
        setIsAuthenticated(true);
        setState((prev) => ({
          ...prev,
          profile: {
            ...prev.profile,
            ...data.user,
          },
        }));
      } else {
        setIsAuthenticated(true);
      }
      return { success: true, user: userObj, role: data.user?.role || data.role };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || 'Email verification failed. Please try again.',
      };
    }
  };

  const resendEmailOtp = async (
    challengeId: string
  ): Promise<{
    success: boolean;
    message?: string;
    error?: string;
    retryAfterSeconds?: number;
    expiresInSeconds?: number;
    resendCooldownSeconds?: number;
  }> => {
    try {
      const data = await apiClient.resendEmailOtp(challengeId);
      return {
        success: true,
        message: data.message,
        expiresInSeconds: data.expiresInSeconds,
        resendCooldownSeconds: data.resendCooldownSeconds,
      };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || 'Failed to resend code.',
        retryAfterSeconds: err?.retryAfterSeconds,
      };
    }
  };

  const register = async (
    payload: RegistrationPayload
  ): Promise<{ success: boolean; error?: string; code?: string; field?: string }> => {
    try {
      const res = await apiFetch(`${getApiBaseUrl()}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const resData = await res.json().catch(() => null);
      if (!res.ok) {
        return {
          success: false,
          error:
            resData?.error ||
            `Unable to connect to AIIMS server (HTTP ${res.status}). Please verify that the backend is running.`,
          code: resData?.code || 'SERVER_ERROR',
          field: resData?.field,
        };
      }
      if (!resData) {
        return {
          success: false,
          error: 'Received empty response from server. Please verify backend connection.',
          code: 'EMPTY_RESPONSE',
        };
      }
      if (resData.token) {
        setAuthToken(resData.token);
      }
      isHydratingRef.current = false;
      const defaultMode: AudienceMode =
        payload.track === 'Entrepreneur' || payload.primaryGoal === 'ENTREPRENEURSHIP'
          ? 'entrepreneur'
          : 'student';
      if (resData.state) {
        const nextState: LearnerState = {
          ...initialLearnerState,
          ...resData.state,
          aiWallet: {
            ...(resData.state.aiWallet || initialLearnerState.aiWallet),
            audienceMode: resData.state.aiWallet?.audienceMode || defaultMode,
          },
        };
        lastSyncedPayloadRef.current = JSON.stringify(buildWritableLearnerStatePayload(nextState));
        setIsAuthenticated(true);
        setState(nextState);
      } else if (resData.user) {
        setIsAuthenticated(true);
        setState((prev) => ({
          ...prev,
          profile: { ...prev.profile, ...resData.user },
          academicProfile: resData.academicProfile || prev.academicProfile,
          entrepreneurProfile: resData.entrepreneurProfile || prev.entrepreneurProfile,
          aiWallet: {
            ...prev.aiWallet,
            audienceMode: prev.aiWallet?.audienceMode || defaultMode,
          },
        }));
      } else {
        setIsAuthenticated(true);
      }
      return { success: true };
    } catch (err: any) {
      console.warn('Registration network or runtime error:', err);
      const errMsg = String(err?.message || '');
      const isNetworkErr =
        errMsg.includes('Failed to fetch') ||
        errMsg.includes('Network') ||
        errMsg.includes('Connect') ||
        errMsg.includes('refused') ||
        errMsg.includes('CLEARTEXT') ||
        errMsg.includes('timed out') ||
        errMsg.includes('timeout') ||
        errMsg.includes('ECONNREFUSED') ||
        errMsg.includes('UnknownHost') ||
        errMsg.includes('Socket') ||
        errMsg.includes('Unexpected end of JSON input') ||
        errMsg.includes('JSON') ||
        err?.name === 'TypeError' ||
        err?.name === 'SyntaxError' ||
        err?.name === 'AbortError';
      return {
        success: false,
        error: isNetworkErr
          ? `Unable to connect to AIIMS server (${getApiBaseUrl()}). Please verify that the backend is running.`
          : err?.message || "We couldn't create your account right now. Please try again.",
      };
    }
  };

  const logout = () => {
    apiClient.logout().catch((err) => {
      console.warn('Backend logout warning:', err);
    });
    lastSyncedPayloadRef.current = null;
    setAuthToken(null);
    setIsAuthenticated(false);
    setState(initialLearnerState);
    if (window.location.pathname !== '/') {
      window.history.pushState(null, '', '/');
    }
  };

  const setAudienceMode = (mode: AudienceMode) => {
    if (!ENTREPRENEUR_MODE_ENABLED && mode === 'entrepreneur') {
      return;
    }
    setState((prev) => ({
      ...prev,
      aiWallet: {
        ...prev.aiWallet,
        audienceMode: mode,
      },
    }));
  };

  const addToolToWallet = (
    toolId: string,
    primaryCategory: TaskCategory,
    familiarity: ToolFamiliarity = 'exploring',
    userNotes?: string
  ) => {
    setState((prev) => {
      const currentTools = prev.aiWallet?.userTools || [];
      const exists = currentTools.find((t) => t.toolId === toolId);
      if (exists) return prev;

      const newItem: UserToolItem = {
        toolId,
        addedAt: new Date().toISOString().split('T')[0],
        familiarity,
        primaryCategory,
        userNotes: userNotes || '',
        customTags: ['my-toolkit'],
      };

      return {
        ...prev,
        aiWallet: {
          ...prev.aiWallet,
          userTools: [newItem, ...currentTools],
        },
      };
    });
  };

  const addMultipleToolsToWallet = (newTools: UserToolItem[]) => {
    setState((prev) => {
      const currentTools = prev.aiWallet?.userTools || [];
      const currentIds = new Set(currentTools.map((t) => t.toolId));
      const toolsToAdd = newTools.filter((t) => !currentIds.has(t.toolId));
      if (toolsToAdd.length === 0) return prev;

      return {
        ...prev,
        aiWallet: {
          ...prev.aiWallet,
          userTools: [...toolsToAdd, ...currentTools],
        },
      };
    });
  };

  const removeToolFromWallet = (toolId: string) => {
    setState((prev) => ({
      ...prev,
      aiWallet: {
        ...prev.aiWallet,
        userTools: (prev.aiWallet?.userTools || []).filter((t) => t.toolId !== toolId),
      },
    }));
    // Authoritatively persist wallet removal via Phase C backend API
    apiClient.removeFromWallet(toolId).catch((err) => {
      console.warn('Backend wallet tool removal warning:', err);
    });
  };

  const updateToolFamiliarity = (
    toolId: string,
    familiarity: ToolFamiliarity,
    userNotes?: string
  ) => {
    setState((prev) => ({
      ...prev,
      aiWallet: {
        ...prev.aiWallet,
        userTools: (prev.aiWallet?.userTools || []).map((t) =>
          t.toolId === toolId
            ? { ...t, familiarity, ...(userNotes !== undefined ? { userNotes } : {}) }
            : t
        ),
      },
    }));
  };

  const dismissRecommendation = (recommendationId: string) => {
    setState((prev) => ({
      ...prev,
      aiWallet: {
        ...prev.aiWallet,
        dismissedRecommendations: [
          ...(prev.aiWallet?.dismissedRecommendations || []),
          recommendationId,
        ],
      },
    }));
  };

  const saveSolvedWorkflow = (workflow: Omit<SolvedWorkflow, 'id' | 'createdAt'>) => {
    const fullWorkflow: SolvedWorkflow = {
      ...workflow,
      id: `wf-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    setState((prev) => {
      const currentSolver = prev.solver || { latestWorkflow: null, history: [] };
      return {
        ...prev,
        solver: {
          latestWorkflow: fullWorkflow,
          history: [fullWorkflow, ...currentSolver.history],
        },
      };
    });
  };

  const saveUserProject = (project: Omit<UserProject, 'id' | 'createdAt'>) => {
    const fullProject: UserProject = {
      ...project,
      id: `proj-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    setState((prev) => {
      const currentBuild = prev.build || { projects: [], activeProjectId: null };
      return {
        ...prev,
        build: {
          projects: [fullProject, ...currentBuild.projects],
          activeProjectId: fullProject.id,
        },
      };
    });
  };

  const setRadarOpportunityContext = (
    ctx: {
      activeSignalId: string;
      opportunityTitle?: string;
      opportunityDesc?: string;
      passedContext?: any;
    } | null
  ) => {
    setState((prev) => ({
      ...prev,
      radarOpportunityContext: ctx
        ? {
            activeSignalId: ctx.activeSignalId,
            opportunityTitle: ctx.opportunityTitle,
            opportunityDesc: ctx.opportunityDesc,
            passedContext: ctx.passedContext,
          }
        : undefined,
    }));
  };

  return (
    <LearnerContext.Provider
      value={{
        state,
        isAuthenticated,
        isAuthLoading,
        login,
        verifyTotp,
        verifyEmailOtp,
        resendEmailOtp,
        register,
        logout,
        saveAssessmentAnswer,
        setQuestionIndex,
        completeAssessment,
        unlockAnalysis,
        viewAnalysis,
        generateAIProfile,
        refreshAIProfile,
        selectClarityArea,
        setClarityTopic,
        saveClarityReflection,
        completeClarityTopic,
        saveClarityTaskResult,
        refreshLearnerState,
        completeFocusTask,
        selectFocusTrack,
        changeFocusTrack,
        clearFocusSelection,
        updateFocusSessionConfig,
        startFocusSession,
        pauseFocusSession,
        resumeFocusSession,
        completeFocusPeriod,
        startBreakPeriod,
        skipBreakPeriod,
        endFocusSession,
        clearFocusSessionHistory,
        investigateSignal,
        completeRelevance,
        toggleSaveSignal,
        dismissSignal,
        awardCredits,
        refreshCredits,
        setAuthoritativeBalance,
        setAudienceMode,
        addToolToWallet,
        addMultipleToolsToWallet,
        removeToolFromWallet,
        updateToolFamiliarity,
        dismissRecommendation,
        saveSolvedWorkflow,
        saveUserProject,
        setRadarOpportunityContext,
        markNotificationRead,
        clearNotifications,
        resetState,
      }}
    >
      {children}
    </LearnerContext.Provider>
  );
};

export const useLearner = () => {
  const context = useContext(LearnerContext);
  if (!context) {
    throw new Error('useLearner must be used within a LearnerProvider');
  }
  return context;
};
