export type ProgressionStage =
  'Knowing' | 'Understanding' | 'Recognising' | 'Applying' | 'Adapting';

export type Stream = 'TECH' | 'NON_TECH';

export type LearnerTrack = 'Student' | 'Entrepreneur';

export interface AcademicProfile {
  id?: string;
  track?: LearnerTrack;
  // Academic Identity
  stream: Stream;
  streamSubCategory?: string;
  educationLevel: string;
  programId: string;
  programName: string;
  specializationId: string;
  specializationName: string;
  yearOfStudy: number;
  admissionYear: number;
  expectedGraduationYear: number;
  // Institute
  instituteId?: string;
  instituteName?: string;
  // Cohort (analytics population)
  cohortId?: string;
  cohortDisplayName?: string;
  // AI Context (personalization signals — NOT capability scores)
  aiFamiliarity?: string;
  aiUsageContexts?: string[];
  primaryGoal?: string;
  isComplete?: boolean;
}

export interface EntrepreneurProfile {
  id?: string;
  fullName: string;
  ventureName?: string;
  industry: string;
  problemStatement?: string;
  ventureStage: string;
  primaryGoal?: string;
  skillsToDevelop?: string[];
  businessChallenges?: string[];
  preferredSupport?: string[];
  isComplete?: boolean;
}

export interface DeviceBindingInfo {
  deviceIdHash?: string;
  deviceName?: string;
  platform?: 'web' | 'android' | 'ios' | 'other';
  bindingStatus?: 'BOUND' | 'UNBOUND';
  boundAt?: string | Date | null;
  lastSeenAt?: string | Date | null;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: UserRole | string;
  track?: LearnerTrack;
  college?: string;
  targetGoal: string;
  stage: ProgressionStage;
  xpPoints: number;
  aiimsCredits: number;
  deviceBinding?: DeviceBindingInfo;
  /** Staff accounts only */
  twoStepVerification?: { enabled: boolean; required: boolean };
}

export interface DimensionScore {
  dimension: string;
  score: number;
  benchmark: number;
}

export interface PersistentAILearnerProfile {
  summary: string;
  strengths: string[];
  weaknesses: string[];
  skillGaps: string[];
  learningPreferences: string[];
  improvementAreas: string[];
  recommendedFocus: string;
  recommendedRoles?: string[];
  confidenceScore?: number;
  version: number;
  generatedAt: string;
  generationCost: number;
  assessmentScoreAtGeneration?: number;
}

export interface PeerBranchComparisonResult {
  available: boolean;
  reason?: string;
  comparisonType: 'SAME_BRANCH_ACROSS_COLLEGES';
  branchName?: string;
  totalComparableRecords: number;
  minRequiredRecords: number;
  distinctCollegesCount?: number;
  peerAverage?: number;
  median?: number;
  p90?: number;
  capabilityAverages?: {
    usingAI: number;
    understandingAI: number;
    solvingWithAI: number;
    checkingAI: number;
    adaptingToAI: number;
  };
  userScore?: number;
  userPercentile?: number;
  message?: string;
}

export interface CohortAllComparisonResult {
  available: boolean;
  reason?: string;
  comparisonType: 'ALL_BRANCHES_COHORT';
  totalComparableRecords: number;
  minRequiredRecords: number;
  cohortAverage?: number;
  median?: number;
  p90?: number;
  capabilityAverages?: {
    usingAI: number;
    understandingAI: number;
    solvingWithAI: number;
    checkingAI: number;
    adaptingToAI: number;
  };
  normalizationNote?: string;
  userScore?: number;
  userPercentile?: number;
  message?: string;
}

export interface CapabilityGap {
  id: string;
  capabilityArea: string;
  currentLevel: number;
  targetLevel: number;
  aiInterpretation: string;
  mentorOverride?: string;
  isOverridden: boolean;
}

export interface FocusArea {
  id: string;
  title: string;
  priority: 'High' | 'Medium' | 'Low';
  aiReasoning: string;
  mentorOverride?: string;
  estimatedCredits: number;
  status: 'Pending' | 'In Progress' | 'Completed';
}

// ==========================================
// FOCUS SESSION, BREAK & HISTORY TYPES (Phase 6C)
// ==========================================

export type FocusSessionLifecycleState =
  'idle' | 'focusing' | 'paused' | 'break' | 'completed' | 'abandoned';

export type FocusPeriodType = 'focus' | 'short_break' | 'long_break';

export interface FocusSessionConfig {
  focusDurationMinutes: number;
  breakDurationMinutes: number;
  enableLongBreak: boolean;
  longBreakDurationMinutes: number;
  longBreakInterval: number;
  soundEnabled: boolean;
}

export interface ActiveFocusSessionState {
  id: string;
  trackTitle: string;
  intention?: string;
  sessionState: FocusSessionLifecycleState;
  periodType: FocusPeriodType;
  targetEndTime: number | null;
  totalPeriodSeconds: number;
  remainingSeconds: number;
  pausedAt: number | null;
  accumulatedFocusSeconds: number;
  sessionStartEpoch: number;
  completedCycles: number;
  config: FocusSessionConfig;
}

export interface FocusSessionRecord {
  id: string;
  trackTitle: string;
  intention?: string;
  focusDurationMinutes: number;
  actualFocusSeconds: number;
  breakDurationMinutes: number;
  startedAt: string;
  completedAt: string;
  status: 'completed' | 'abandoned';
  cyclesCompleted: number;
}

export type RadarCategory =
  | 'New Models'
  | 'Agentic AI'
  | 'Coding'
  | 'Research'
  | 'Multimodal'
  | 'Image & Video'
  | 'Automation'
  | 'Productivity'
  | 'Tech Shift'
  | 'Workflow'
  | 'New Tool'
  | 'Role Shift'
  | 'Model Release';

export interface RadarSignal {
  id: string;
  title: string;
  summary: string;
  category: RadarCategory;
  impactLevel?: 'Critical' | 'High' | 'Medium' | 'Low';
  publishedAt?: string;
  source?: string;
  capabilities?: string[];
  affectedDomains?: string[];
  recommendedTasks?: string[];
  relatedTools?: string[];
  investigationAvailable?: boolean;
  tags?: string[];
  active?: boolean;
  scaffold: {
    yesterday: string;
    today: string;
    whatChanged: string;
    whosAffected: string;
  };
  dateTime?: string;
  previousState?: string;
  currentState?: string;
  relevanceContext?: string;
  investigationStatus?: 'uninvestigated' | 'in_progress' | 'completed';
  isFollowed?: boolean;
  isSaved?: boolean;
}

export interface CreditTransaction {
  id: string;
  transactionType?: 'LEVEL_COMPLETION' | 'SIGNAL_INVESTIGATION' | 'REFLECTION' | 'SPEND';
  type?: 'EARN' | 'SPEND';
  source?: 'ASSESSMENT' | 'RADAR' | 'MENTOR';
  sourceId?: string;
  amount: number;
  description: string;
  timestamp: string;
  previousBalance?: number;
  newBalance?: number;
}

export interface AIRelevanceReport {
  relevanceScore: number;
  whyItMatters: string;
  actionableTakeaway: string;
}

export const CREDIT_CONFIG = {
  LEVEL_COMPLETION_REWARD: 10,
  SIGNAL_INVESTIGATION_REWARD: 30,
  REFLECTION_REWARD: 0,
  EVIDENCE_SUBMISSION_REWARD: 25,
};

// ==========================================
// AI WALLET TYPES & EXTENDED SCHEMAS
// ==========================================

export type TaskCategory =
  | 'Reasoning & Writing'
  | 'Agentic Coding'
  | 'Multi-Modal'
  | 'Research & RAG'
  | 'Image & Vision'
  | 'Data Analysis'
  | 'Presentation'
  | 'Video'
  | 'Audio & Voice'
  | 'Automation';

export type ToolFamiliarity = 'exploring' | 'practicing' | 'proficient' | 'mastered';

export type ToolLifecycleStatus =
  'NEW' | 'RECENTLY_UPDATED' | 'ACTIVE' | 'UPDATED' | 'DEPRECATED' | 'DISCONTINUED' | 'UNVERIFIED';

export type VerificationStatus =
  'VERIFIED' | 'COMMUNITY_VERIFIED' | 'UNVERIFIED' | 'PENDING_VERIFICATION';

export type PricingType =
  'FREE' | 'FREE_TIER' | 'FREE_TRIAL' | 'FREEMIUM' | 'PAID' | 'ENTERPRISE' | 'UNKNOWN';

export interface ToolPricing {
  type: PricingType;
  summary: string;
  freeTierAvailable: boolean;
  freeTrialAvailable: boolean;
  trialDurationDays?: number;
  freeTierLimitations?: string;
  startingPriceMonthlyUsd?: number;
  verified: boolean;
  lastVerifiedAt?: string;
}

export interface ToolLearningTrackLevel {
  level: 1 | 2 | 3 | 4 | 5;
  levelName: 'DISCOVER' | 'EXPLORE' | 'PRACTICE' | 'ADVANCED' | 'MASTER';
  title: string;
  description: string;
  keyTopics: string[];
  suggestedWorkflow: string;
}

export type RecommendationType =
  | 'REQUIREMENT_MATCH'
  | 'ALTERNATIVE_TOOL'
  | 'TASK_BASED'
  | 'FOCUS_BASED'
  | 'SKILL_GAP'
  | 'TOOLKIT_GAP'
  | 'LEARNING_RECOMMENDATION'
  | 'RADAR_DISCOVERY'
  | 'ASSESSMENT_PROMPT';

export interface AITool {
  id: string;
  name: string;
  provider: string;
  description: string;
  shortDescription?: string;
  officialWebsite: string;
  websiteUrl?: string;
  category: TaskCategory;
  categories: TaskCategory[];
  domains: string[];
  subdomains?: string[];
  capabilities: string[];
  useCases: string[];
  tasks: string[];
  targetUsers?: string[];
  inputTypes?: string[];
  outputTypes?: string[];
  supportedPlatforms?: string[];
  supportedLanguages?: string[];
  strengths: string[];
  limitations: string[];
  modelInformation?: string;
  versionInformation?: string;
  pricingDetails: ToolPricing;
  pricing?: string; // Concise summary text
  learningTrack?: ToolLearningTrackLevel[];
  firstSeenAt: string; // ISO string
  lastVerifiedAt: string; // ISO string
  lastUpdatedAt: string; // ISO string
  status: ToolLifecycleStatus;
  verificationStatus: VerificationStatus;
  sourceUrls: string[];
  tags: string[];
  iconName?: string;
  activeStatus: boolean;

  // Market AI Tools Catalog Phase A/C/D Tier Provenance
  marketTier?: number | null;
  marketTierName?: 'Starter' | 'Growth' | 'Leading' | 'Enterprise' | 'Unrated';
  marketTierLabel?: string;
  pricingSourceUrl?: string | null;
  pricingVerifiedAt?: string | null;
  paidPlans?: Array<{
    name: string;
    price: number | string;
    currency: string;
    billingPeriod: string;
    limits?: string;
  }>;
  freePlan?: string;
  freePlanDetails?: string;

  // Metadata helpers for matching & recommendations
  taskMappings: string[];
  relevantRoles?: string[];
  skillLevel?: string;
  familiarityGuidance?: Partial<Record<ToolFamiliarity, string>>;
  relatedTools?: string[];
  alternatives?: string[];
  radarTopics?: string[];
  clarityTopics?: string[];
  focusTracks?: string[];
  comparisonMetadata?: Record<string, any>;
}

export interface UserToolItem {
  toolId: string;
  addedAt: string;
  familiarity: ToolFamiliarity;
  userNotes?: string;
  primaryCategory: TaskCategory;
  customTags?: string[];
}

export interface ToolRecommendation {
  id: string;
  toolId: string;
  type: RecommendationType;
  matchedSignals?: RecommendationType[];
  reason: string;
  relatedTask?: string;
  relatedSkill?: string;
  relevance?: string;
  actionLabel?: string;
  status: 'active' | 'dismissed' | 'added';
  createdAt: string;
}

export interface SearchIntentConstraints {
  budget?: string;
  platform?: string[];
  language?: string[];
  noCode?: boolean;
  openSource?: boolean;
  freeOnly?: boolean;
  freeTrial?: boolean;
  budgetMaxUsd?: number;
  privacyFocused?: boolean;
  localOffline?: boolean;
}

export interface ComparisonIntentDetails {
  type: 'alternative' | 'compare' | 'like_tool' | null;
  referenceTool?: string;
}

// -------------------------------------------------------------
// Market AI Tools Catalog 13-Domain Taxonomy & Market Tiers
// -------------------------------------------------------------
export type MarketTier = 1 | 2 | 3 | 4;
export type MarketTierName = 'Starter' | 'Growth' | 'Leading' | 'Enterprise' | 'Unrated';

export interface MarketTierDefinition {
  tier: MarketTier;
  name: MarketTierName;
  label: string;
  badgeVariant: 'level1' | 'level2' | 'level3' | 'level4';
  description: string;
}

export const MARKET_TIER_DEFINITIONS: Record<MarketTier, MarketTierDefinition> = {
  1: {
    tier: 1,
    name: 'Starter',
    label: 'Starter (Tier 1)',
    badgeVariant: 'level1',
    description: 'Emerging, open-source, indie-developed, and low-cost AI tools.',
  },
  2: {
    tier: 2,
    name: 'Growth',
    label: 'Growth (Tier 2)',
    badgeVariant: 'level2',
    description: 'Popular high-velocity SaaS AI products with established team tiers.',
  },
  3: {
    tier: 3,
    name: 'Leading',
    label: 'Leading (Tier 3)',
    badgeVariant: 'level3',
    description: 'Flagship category benchmarks with widespread global user adoption.',
  },
  4: {
    tier: 4,
    name: 'Enterprise',
    label: 'Enterprise (Tier 4)',
    badgeVariant: 'level4',
    description: 'Mission-critical enterprise platforms with strict compliance and SLAs.',
  },
};

export type CanonicalDomainId =
  | 'video-editing'
  | 'data-analytics'
  | 'graphic-design'
  | 'reasoning-writing'
  | 'agentic-coding'
  | 'research-rag'
  | 'presentation'
  | 'automation'
  | 'audio-voice'
  | 'business-operations'
  | 'marketing-growth'
  | 'health-medical'
  | 'legal-compliance';

export interface CanonicalDomainMeta {
  id: CanonicalDomainId;
  name: string;
  description: string;
  iconName: string;
}

export const CANONICAL_DOMAINS: CanonicalDomainMeta[] = [
  {
    id: 'video-editing',
    name: 'Video Editing & Generation',
    description: 'Cinematic video synthesis, automated timeline editing, and avatar presentation.',
    iconName: 'Video',
  },
  {
    id: 'data-analytics',
    name: 'Data Analytics & Intelligence',
    description:
      'Natural language SQL queries, automated metric insights, and computational notebooks.',
    iconName: 'BarChart2',
  },
  {
    id: 'graphic-design',
    name: 'Graphic Design & Visual Arts',
    description:
      'Photorealistic image generation, brand asset design, vector illustration, and canvas workflows.',
    iconName: 'Palette',
  },
  {
    id: 'reasoning-writing',
    name: 'Reasoning & Long-Form Writing',
    description:
      'Deep structured analysis, long-context writing, editorial review, and conversational reasoning.',
    iconName: 'BookOpen',
  },
  {
    id: 'agentic-coding',
    name: 'Agentic Coding & Software Engineering',
    description:
      'AI IDE copilots, automated full-stack code scaffolding, terminal agents, and debugging assistants.',
    iconName: 'Code',
  },
  {
    id: 'research-rag',
    name: 'Research & Grounded Citations',
    description:
      'Academic literature synthesis, verified web citations, notebook RAG, and document grounding.',
    iconName: 'Search',
  },
  {
    id: 'presentation',
    name: 'Presentation & Pitch Deck Generation',
    description:
      'AI slide deck creation, dynamic layout generation, and executive pitch deck structuring.',
    iconName: 'Layers',
  },
  {
    id: 'automation',
    name: 'Workflow Automation & Integration',
    description:
      'Visual API automation, multi-app routing, scheduled task execution, and workspace sync.',
    iconName: 'Zap',
  },
  {
    id: 'audio-voice',
    name: 'Audio & Voice Synthesis',
    description:
      'Studio-quality voice cloning, speech-to-text transcription, and generative music creation.',
    iconName: 'Volume2',
  },
  {
    id: 'business-operations',
    name: 'Business Operations & Strategy',
    description:
      'Meeting intelligence, internal corporate knowledge search, and operational workflow orchestration.',
    iconName: 'Briefcase',
  },
  {
    id: 'marketing-growth',
    name: 'Marketing & Growth Content',
    description:
      'Copywriting, SEO optimization, social audience growth, and multi-channel campaign generation.',
    iconName: 'TrendingUp',
  },
  {
    id: 'health-medical',
    name: 'Health & Clinical Research',
    description:
      'Clinical documentation copilot, medical evidence retrieval, and diagnostic literature analysis.',
    iconName: 'Activity',
  },
  {
    id: 'legal-compliance',
    name: 'Legal & Contract Analysis',
    description:
      'Contract risk extraction, case law research, regulatory compliance audit, and legal document review.',
    iconName: 'Shield',
  },
];

export type ReportCategory =
  'PRICING_OUTDATED' | 'LINK_BROKEN' | 'TIER_INCORRECT' | 'CAPABILITY_CHANGED' | 'OTHER';

export interface ToolReportInput {
  reportCategory: ReportCategory;
  description: string;
  sourceUrl?: string;
}

export interface ToolReportResponse {
  success: boolean;
  message: string;
  report?: {
    id: string;
    toolId: string;
    reportCategory: string;
    description: string;
    sourceUrl?: string | null;
    status: string;
    createdAt: string;
  };
  error?: string;
  code?: string;
}

export type ToolReportStatus = 'PENDING' | 'UNDER_REVIEW' | 'RESOLVED' | 'REJECTED';

export interface AdminToolReportToolInfo {
  id: string;
  name: string;
  provider: string;
  category?: string;
  marketTier?: number | null;
  officialWebsite?: string;
  pricingSourceUrl?: string | null;
  pricingVerifiedAt?: string | null;
  verificationStatus?: string;
  activeStatus?: boolean;
  description?: string;
  pricingDetails?: Record<string, unknown>;
}

export interface AdminToolReportReporterInfo {
  id: string;
  name?: string;
  email?: string;
}

export interface AdminToolReportReviewerInfo {
  id: string;
  name?: string;
  email?: string;
}

export interface AdminToolReportItem {
  id: string;
  toolId: string;
  reportCategory: ReportCategory;
  description: string;
  sourceUrl?: string | null;
  status: ToolReportStatus;
  reviewerId?: string | null;
  reviewNotes?: string | null;
  createdAt: string;
  updatedAt: string;
  tool?: AdminToolReportToolInfo | null;
  reporter?: AdminToolReportReporterInfo | null;
  reviewer?: AdminToolReportReviewerInfo | null;
}

export interface AdminToolReportMetrics {
  pending: number;
  underReview: number;
  resolved: number;
  rejected: number;
  total: number;
}

export interface AdminToolReportsListResponse {
  success: boolean;
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  metrics: AdminToolReportMetrics;
  reports: AdminToolReportItem[];
  error?: string;
  code?: string;
}

export interface AdminToolReportDetailResponse {
  success: boolean;
  report: AdminToolReportItem;
  error?: string;
  code?: string;
}

export interface AdminUpdateToolReportResponse {
  success: boolean;
  message: string;
  report: AdminToolReportItem;
  error?: string;
  code?: string;
}

export interface AmbiguityInfo {
  isAmbiguous: boolean;
  missingInformation: string[];
  clarificationNeeded: boolean;
}

export interface SearchIntent {
  originalQuery: string;
  intent: string;
  primaryGoal: string;
  domain: string[];
  domainConfidence: number;
  tasks: string[];
  requiredCapabilities: string[];
  optionalCapabilities: string[];
  inputTypes: string[];
  outputTypes: string[];
  constraints: SearchIntentConstraints;
  knownTools: string[];
  comparisonIntent?: ComparisonIntentDetails | null;
  ambiguity: AmbiguityInfo;
  specificity: 'broad' | 'moderate' | 'specific';
  freshnessRequirement?: 'low' | 'normal' | 'high';
  keywords: string[];
  exclusions: string[];

  // Legacy compatibility helpers
  task?: string;
  desiredOutcome?: string;
  categories?: TaskCategory[];
  subdomains?: string[];
  alternativeIntent?: boolean;
}

export interface RequirementProfile {
  goal: string;
  workflow: string[];
  requiredCapabilities: string[];
  optionalCapabilities: string[];
  desiredOutput: string;
  domain: string;
  domainSpecificity: 'explicit' | 'inferred' | 'unspecified';
  constraints: SearchIntentConstraints;
  ambiguityLevel: 'none' | 'low' | 'moderate' | 'high';
  knownTools: string[];
}

export interface ToolMatchResult {
  tool: AITool;
  relevanceScore: number; // 0 to 100
  matchScore: number; // 0 to 100 satisfy requirement
  confidence: number; // 0.0 to 1.0 evidence/intent confidence
  evidenceCoverage: number; // 0.0 to 1.0 verified capability coverage
  matchLabel: 'Strong match' | 'Good match' | 'Potential match';
  matchReason: string;
  whyMatches: string[];
  matchedCapabilities: string[];
  missingCapabilities?: string[];
  matchedDomains: string[];
  isExactRequirementMatch: boolean;
}

export interface ToolSearchResult {
  query: string;
  intent: SearchIntent;
  requirementProfile?: RequirementProfile;
  totalMatches: number;
  matches: ToolMatchResult[];
  toolCombinations?: {
    workflowTitle: string;
    explanation: string;
    suggestedTools: AITool[];
  }[];
  suggestionsIfNoMatches?: string[];
}

export interface ComparisonCriterion {
  criterion: string;
  importance: string;
  evaluations: Record<string, string>; // toolId -> textual evaluation
}

export interface RequirementToolComparison {
  userRequirement?: string;
  taskDomain: string;
  tools: AITool[];
  comparisonCriteria: ComparisonCriterion[];
  fitAnalysis: Record<
    string,
    {
      whyItFits: string;
      bestSuitedScenario: string;
      keyTradeoff: string;
    }
  >;
  overallSynthesis: string;
  containsUnverifiedTools?: boolean;
  isAIAssessed?: boolean;
  aiProviderUsed?: string;
}

export interface ComparisonPoint {
  feature: string;
  toolAFit: string;
  toolBFit: string;
}

export interface ToolComparison {
  task: string;
  toolA: AITool;
  toolB: AITool;
  comparisonPoints: ComparisonPoint[];
  keyConsideration: string;
  summaryQuestion: string;
}

export interface SolvedWorkflow {
  id: string;
  problemSummary: string;
  requiredCapability: string;
  capabilityDescription: string;
  workflowSteps: { stepNumber: number; title: string; description: string; toolCategory: string }[];
  matchedTools: { name: string; category: string; inWallet: boolean; reason: string }[];
  suggestedApproach: string;
  createdAt: string;
  sourceSignalId?: string;
}

export interface UserProject {
  id: string;
  title: string;
  description: string;
  category: string;
  workflowId?: string;
  toolsUsed: string[];
  createdAt: string;
  status: 'active' | 'archived';
}

export type AudienceMode = 'student' | 'entrepreneur';

// ==========================================
// EVALUATOR & TASK SUBMISSION TYPES
// ==========================================

export type UserRole = 'learner' | 'evaluator' | 'admin';

export type SubmissionStatus =
  | 'submitted'
  | 'resubmitted'
  | 'claimed'
  | 'in_review'
  | 'feedback_given'
  | 'revision_requested'
  | 'accepted'
  | 'evaluated'
  | 'finalized';

export interface RubricCriterion {
  id: string;
  name: string;
  description: string;
  minScore: number;
  maxScore: number;
}

export const RUBRIC_CRITERIA_LIST: RubricCriterion[] = [
  {
    id: 'clarity',
    name: 'Clarity & Communication',
    description:
      'Precision of prompt wording, conciseness, readability, and unambiguous instructions.',
    minScore: 1,
    maxScore: 5,
  },
  {
    id: 'logical_structure',
    name: 'Logical Structure',
    description:
      'Systematic organization, contextual framing, step-by-step reasoning, and clear deliverable specifications.',
    minScore: 1,
    maxScore: 5,
  },
  {
    id: 'constraint_handling',
    name: 'Constraint Handling',
    description:
      'Rigorous adherence to explicit constraints, edge-case guardrails, and format instructions.',
    minScore: 1,
    maxScore: 5,
  },
  {
    id: 'practical_ai',
    name: 'Practical AI Application',
    description:
      'Effectiveness of model context utilization, domain alignment, and real-world workflow applicability.',
    minScore: 1,
    maxScore: 5,
  },
  {
    id: 'output_quality',
    name: 'Output Quality',
    description:
      'Relevance, depth, accuracy, and operational usability of the generated AI output.',
    minScore: 1,
    maxScore: 5,
  },
];

export type RubricScores = Record<string, number>;

export interface StatusHistoryEntry {
  changedBy: string;
  changedByName?: string;
  changedAt: string;
  fromStatus: string;
  toStatus: string;
  note?: string;
}

export interface SubmissionItem {
  _id?: string;
  id?: string;
  learner: string | { _id?: string; id?: string; name?: string; email?: string };
  learnerName?: string;
  learnerEmail?: string;
  taskId: string;
  taskTitle?: string;
  taskDescription?: string;
  prompt?: string;
  answerContent: string;
  status: SubmissionStatus;
  evaluator?: string | { _id?: string; id?: string; name?: string } | null;
  evaluatorName?: string;
  rubricScores?: RubricScores;
  score?: number;
  rawScore?: number;
  percentage?: number;
  writtenFeedback: string;
  strengths?: string;
  improvements?: string;
  questionText?: string;
  instructions?: string;
  expectedDeliverables?: string;
  claimedAt?: string;
  evaluatedAt?: string;
  lockExpiresAt?: string;
  rewardAwarded?: boolean;
  rewardAmount?: number;
  rewardTxId?: string;
  focusSection?: string;
  executionHistory?: any[];
  evaluationVersions?: any[];
  revisionCount: number;
  statusHistory?: StatusHistoryEntry[];
  submittedAt: string;
  reviewedAt?: string;
  createdAt: string;
  updatedAt: string;
  waitingTimeMs?: number;
  waitingTimeFormatted?: string;
  module?: string;
  topic?: string;
  topicId?: string;
  setNumber?: number;
  formattedSet?: string;
  difficulty?: 'Easy' | 'Medium' | 'Hard' | string;
  sectionName?: string;
  questionNumber?: number;
  formattedQuestionNumber?: string;
  inputRequirements?: string;
  outputRequirements?: string;
  scoringRubric?: Array<{
    criterion: string;
    maxScore: number;
    description: string;
  }>;
  userPrompt?: string;
  aiOutput?: string;
  modelUsed?: string;
  executionTimeMs?: number;
  promptHistory?: any[];
}

export interface LearnerManagementItem {
  learnerId: string;
  learnerName: string;
  learnerEmail: string;
  college?: string;
  track?: string;
  isActive?: boolean;
  accountStatus?: string;
  clarityCount: number;
  focusCount: number;
  totalSubmissions: number;
  pendingCount: number;
  inProgressCount: number;
  reviewedCount: number;
  evaluatedCount: number;
  finalizedCount: number;
  rewardsIssuedCount: number;
  lastSubmissionAt: string | null;
  lastSubmissionTimestamp: number;
}

export interface EvaluatorDashboardStats {
  totalLearners: number;
  totalSubmissions: number;
  pendingReviews: number;
  inProgress: number;
  evaluated: number;
  finalized: number;
  rewardsIssued: number;
}

export interface EvaluatorLearnersResponse {
  success: boolean;
  learners: LearnerManagementItem[];
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
  stats: EvaluatorDashboardStats;
}

export interface LearnerSubmissionsResponse {
  success: boolean;
  learner: {
    id: string;
    name: string;
    email: string;
    college?: string;
    track?: string;
    stage?: string;
    isActive?: boolean;
    accountStatus?: string;
    xpPoints?: number;
    aiimsCredits?: number;
  };
  stats: {
    totalSubmissions: number;
    clarityCount?: number;
    focusCount?: number;
    pendingReviews: number;
    inProgressCount: number;
    completedReviews: number;
    /** Sent back to the student for changes; neither pending nor reviewed. */
    revisionRequestedCount?: number;
    clarityStats: {
      total: number;
      pending: number;
      completed: number;
      revisionRequested?: number;
      easy: { total: number; pending: number };
      medium: { total: number; pending: number };
      hard: { total: number; pending: number };
    };
    focusStats: {
      total: number;
      pending: number;
      completed: number;
      revisionRequested?: number;
      sections: Record<string, { total: number; pending: number; completed: number }>;
    };
  };
  submissions?: SubmissionItem[];
  pagination?: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
  clarity: SubmissionItem[];
  focus: SubmissionItem[];
}

export interface PendingSummaryResponse {
  success: boolean;
  totalPending: number;
  clarityPending: number;
  focusPending: number;
  learnersWithPending: Array<{
    learnerId: string;
    learnerName: string;
    learnerEmail: string;
    pendingCount: number;
    clarityPending: number;
    focusPending: number;
    latestPendingSubmissionId?: string | null;
    latestSubmittedAt: string | null;
  }>;
  recentPendingSubmissions?: Array<{
    id: string;
    learnerId: string;
    learnerName: string;
    learnerEmail: string;
    taskId: string;
    taskTitle: string;
    module: string;
    status: string;
    submittedAt: string | null;
  }>;
}

export interface TaskItem {
  _id?: string;
  id?: string;
  taskId: string;
  title: string;
  description: string;
  category: string;
  level: number;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface EvaluatorItem {
  id: string;
  _id?: string;
  name: string;
  email: string;
  role: 'evaluator' | 'admin';
  isActive: boolean;
  mustChangePassword?: boolean;
  createdAt?: string;
}

export interface AuditLogItem {
  id?: string;
  _id?: string;
  actor: string;
  actorName?: string;
  actorEmail?: string | null;
  actorRole: string;
  action: string;
  target?: string;
  targetLabel?: string | null;
  targetType?: string;
  time: string;
  details?: Record<string, any>;
}

export interface AdminSummaryMetrics {
  statusCounts: {
    submitted: number;
    in_review: number;
    feedback_given: number;
    revision_requested: number;
    accepted: number;
    total: number;
  };
  metrics: {
    totalSubmissions: number;
    reviewedCount: number;
    pendingReviewCount: number;
    averageReviewTimeMs: number;
    averageReviewTimeFormatted: string;
  };
}

// ==========================================
// PHASE 3: AI WALLET & 13 DOMAIN CARDS TYPES
// ==========================================

export interface DomainCardTool {
  id: string;
  name: string;
  provider: string;
  description: string;
  capabilities: string[];
  officialWebsite: string;
  pricingSummary: string;
  pricingType: string;
  freeTierAvailable: boolean;
  skillLevel?: string;
  lastVerifiedAt?: string;
}

export interface DomainCard {
  id: string;
  title: string;
  description: string;
  category: TaskCategory;
  keyCapabilities: string[];
  subdomains: string[];
  targetAudience: 'student' | 'entrepreneur' | 'both';
  icon: string;
  tools?: DomainCardTool[];
  totalTools?: number;
  hasFreeTier?: boolean;
}

export interface ToolUsageConfirmation {
  id: string;
  userId: string;
  toolId: string;
  toolName: string;
  provider: string;
  taskContext?: string;
  notes?: string;
  confirmedAt: string;
  verificationMethod: 'MANUAL_LEARNER_CONFIRMATION';
  status: 'CONFIRMED';
  idempotencyKey?: string;
}

export interface PersonalizedRecommendationItem {
  toolId: string;
  name: string;
  provider: string;
  domain: string;
  skillTier: 'beginner' | 'advanced';
  pricing: {
    type: string;
    summary: string;
    freeTierAvailable: boolean;
  };
  whyMatches: string[];
  capabilities: string[];
  officialWebsite: string;
  isFreeOrLowCost: boolean;
  lastVerifiedAt?: string;
}

export interface PersonalizedDomainMatchingResult {
  domain: string;
  isPersonalized: boolean;
  profileSource: 'PERSISTENT_AI_PROFILE' | 'GENERAL_DOMAIN_FALLBACK';
  learnerGoal: string;
  learnerSkillLevel: string;
  recommendations: {
    beginner: PersonalizedRecommendationItem[];
    advanced: PersonalizedRecommendationItem[];
  };
  totalMatches: number;
}

// ============================================================================
// Phase 4: Clarity AI Task Lab Types
// ============================================================================

export interface ClarityLearningLevel {
  id: string;
  topic: string;
  name: string;
  title: string;
  levelTier: string;
  description: string;
  icon: string;
  totalQuestions: number;
  completedQuestions: number;
  isFirstAttemptFree: boolean;
  progressPercentage: number;
}

export interface ClarityQuestionSummary {
  questionId: string;
  topic: string;
  level: 'Easy' | 'Medium' | 'Hard';
  track: string;
  title: string;
  promptText: string;
  hint?: string | null;
  testScenario: string;
  expectedCriteria: string[];
  scoringRubric: Array<{
    criterion: string;
    maxScore: number;
    description: string;
  }>;
  learningObjective: string;
  expectedAnswerFormat: string;
  source: string;
  status: string;
  version: number;
  userStatus: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';
  lastScore?: number | null;
  reviewStage?: 'awaiting_review' | 'revision_requested' | 'evaluated';
  attemptId?: string | null;
  assignmentId?: string | null;
  isLocked: boolean;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  reviewNotes?: string | null;
  evaluationGuidance?: string | null;
}

export interface ClarityAttemptResult {
  success: boolean;
  attemptId: string;
  /** Null when the AI pre-check could not run; the evaluator then gives the only score. */
  score: number | null;
  rubricFeedback: Array<{
    criterion: string;
    score: number;
    maxScore: number;
    comment: string;
  }>;
  overallFeedback: string;
  submittedAt: string;
  timeTakenSeconds: number;
  isLocked: boolean;
  creditsDeducted: number;
  isFirstAttemptFree: boolean;
  currentBalance: number;
  xpAwarded: number;
  currentXP: number;
  progression?: any;
}

export interface ClarityProgressSummary {
  success: boolean;
  totalCompleted: number;
  totalQuestions: number;
  totalAttempts: number;
  averageScore: number;
  xpPoints: number;
  aiimsCredits: number;
  levels: {
    understanding: { completed: number; total: number; avgScore: number };
    workflow: { completed: number; total: number; avgScore: number };
    aiAgents: { completed: number; total: number; avgScore: number };
  };
}

export interface ClarityCourseLevelSummary {
  id: string;
  slug: string;
  levelNumber: number;
  title: string;
  subtitle: string;
  description?: string;
  difficulty: 'Easy' | 'Medium' | 'Hard' | string;
  legacyTopic?: string | null;
  questionCount: number;
  completedCount: number;
  avgScore?: number | null;
  isFirstAttemptFree?: boolean;
  costPerSubmission?: number;
}

export interface ClarityCourseMaterialItem {
  id: string;
  levelId?: string | null;
  materialType: 'PPT' | 'DOCUMENT' | 'HARDWARE_SPEC' | 'VIDEO' | string;
  title: string;
  description: string;
  fileFormat: string;
  fileUrl?: string | null;
  originalFileName?: string | null;
  mimeType?: string | null;
  fileSizeBytes?: number | null;
  uploadedAt?: string | null;
  externalUrl?: string | null;
  contentBody?: string | null;
  durationLabel?: string | null;
  /** PDF copy of a PPTX/DOCX/XLSX upload, shown page by page; null when there is none */
  previewUrl?: string | null;
  previewFileSizeBytes?: number | null;
  isCompleted: boolean;
  /** Opened at least once (completion still needs "Mark as completed"). */
  isOpened?: boolean;
}

export interface ClarityCourseAiToolItem {
  linkId: string;
  toolId: string;
  name: string;
  provider?: string;
  category: string;
  shortDescription?: string;
  pricing?: string;
  officialWebsite?: string | null;
  tags?: string[];
  skillLevel?: string | null;
  roleInCourse: string;
  usageNotes: string;
}

export interface ClarityQuizOption {
  id: string;
  label: string;
}

export interface ClarityQuizItem {
  id: string;
  levelId?: string | null;
  title: string;
  description: string;
  passingScore: number;
  isOptional: boolean;
  questionCount: number;
  questions: Array<{
    id: string;
    questionText: string;
    options: ClarityQuizOption[];
    points: number;
    sortOrder: number;
  }>;
  latestAttempt?: {
    id: string;
    attemptNumber: number;
    score: number;
    maxScore: number;
    percentage: number;
    passed: boolean;
    attemptedAt: string;
  } | null;
}

export interface ClarityAssignmentItem {
  id: string;
  levelId?: string | null;
  title: string;
  description: string;
  instructions: string;
  deliverableFormat: string;
  maxScore: number;
  latestSubmission?: {
    id: string;
    submissionText: string;
    attachmentUrl?: string | null;
    status: string;
    score?: number | null;
    feedback?: string;
    submittedAt: string;
  } | null;
}

export interface ClarityCourseDetail {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  estimatedHours: number;
  totalQuestions: number;
  completedQuestions: number;
  progressPct: number;
  completedMaterialIds: string[];
  materials: ClarityCourseMaterialItem[];
  aiTools: ClarityCourseAiToolItem[];
  quizzes: ClarityQuizItem[];
  assignments: ClarityAssignmentItem[];
  levels: ClarityCourseLevelSummary[];
}

export interface ClarityStreamSummary {
  id: string;
  slug: string;
  title: string;
  tagline: string;
  description: string;
  category: string;
  iconKey: string;
  accentColor: string;
  courseCount: number;
  questionCount: number;
  completedQuestionCount: number;
  progressPct: number;
  materialCount: number;
  toolCount: number;
  quizCount: number;
  assignmentCount: number;
  courses: Array<{
    id: string;
    slug: string;
    title: string;
    subtitle: string;
    estimatedHours: number;
    questionCount: number;
    completedQuestionCount: number;
    progressPct: number;
    materialCount: number;
    toolCount: number;
    quizCount: number;
    assignmentCount: number;
    levels: ClarityCourseLevelSummary[];
  }>;
}

export interface ClarityStreamsListResponse {
  success: boolean;
  streams: ClarityStreamSummary[];
  categories: string[];
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
  summary: {
    totalStreams: number;
    totalCourses: number;
    totalQuestions: number;
    completedQuestions: number;
    overallProgressPct: number;
  };
  continueLearning: {
    streamSlug: string;
    streamTitle: string;
    courseId: string;
    courseTitle: string;
    levelId: string | null;
    levelTitle: string | null;
    lastAccessedAt: string;
    /** False when the course was only opened and nothing in it has been studied yet. */
    hasActivity?: boolean;
  } | null;
}

export interface ClarityStreamDetailResponse {
  success: boolean;
  stream: {
    id: string;
    slug: string;
    title: string;
    tagline: string;
    description: string;
    category: string;
    iconKey: string;
    accentColor: string;
  };
  courses: ClarityCourseDetail[];
}

// ============================================================================
// Phase 5: Focus Module Practice Challenges & Timer Types
// ============================================================================

export type FocusChallengeTier = 'Easy' | 'Medium' | 'Hard';

export interface FocusCategorySummary {
  category: string;
  displayName: string;
  description: string;
  whyThisMatters: string;
  practicalApplication: string;
  suggestedTool: string;
  suggestedToolUrl: string;
  questionsCount: {
    Easy: number;
    Medium: number;
    Hard: number;
    total: number;
  };
  completedByLearner: number;
}

export interface FocusTaskQuestion {
  questionId: string;
  topic: string;
  level: FocusChallengeTier;
  track: string;
  title: string;
  promptText: string;
  hint: string;
  testScenario: string;
  expectedCriteria: string[];
  scoringRubric: Array<{
    criterion: string;
    maxScore: number;
    description: string;
  }>;
  learningObjective: string;
  expectedAnswerFormat: string;
  suggestedExternalTool: string;
  suggestedExternalToolUrl: string;
  durationSeconds: number;
}

export interface FocusAttachmentItem {
  attachmentId: string;
  userId?: string;
  attemptId?: string;
  originalFileName: string;
  sanitizedFileName?: string;
  objectKey: string;
  mimeType: string;
  fileSizeBytes: number;
  uploadedAt: string;
  publicUrl?: string;
}

export interface FocusAttemptResult {
  success: boolean;
  attemptId: string;
  score: number;
  rubricFeedback: Array<{
    criterion: string;
    score: number;
    maxScore: number;
    comment: string;
  }>;
  overallFeedback: string;
  submittedAt: string;
  timeTakenSeconds: number;
  isLocked: boolean;
  creditsDeducted: number;
  isFirstAttemptFree: boolean;
  currentBalance: number;
  xpAwarded: number;
}

export interface FocusTimeData {
  assignmentId: string;
  startedAt: string;
  targetEndTime: string;
  remainingSeconds: number;
  durationSeconds: number;
  isExpired: boolean;
  isLocked: boolean;
}

export interface FocusHistoryItem {
  attemptId: string;
  assignmentId: string;
  questionId: string;
  title: string;
  category: string;
  level: string;
  score: number;
  timeTakenSeconds: number;
  submittedAt: string;
  rubricFeedback: any[];
  overallFeedback: string;
  suggestedTool: string;
}

export interface FocusDifficultySummary {
  difficulty: FocusChallengeTier;
  publishedSetCount: number;
  targetSetCount?: number;
  totalQuestions: number;
  completedQuestions: number;
  completedSets: number;
  avgAccuracy: number | null;
  durationSeconds: number;
}

export interface FocusDomainSummary {
  category: string;
  title: string;
  description: string;
  whyThisMatters?: string;
  suggestedTool?: string | null;
  publishedSetCount: number;
  totalQuestions: number;
  completedSets: number;
  completedQuestions: number;
  progressPct: number;
  avgAccuracy: number | null;
  easySetCount: number;
  mediumSetCount: number;
  hardSetCount: number;
  hasActiveAttempt?: boolean;
}

export interface FocusSetAttemptSummary {
  attemptId: string;
  setId: string;
  setNumber: number;
  setTitle: string;
  difficulty: FocusChallengeTier;
  category?: string;
  attemptNumber: number;
  status: 'in_progress' | 'submitted' | 'expired' | string;
  score: number;
  accuracyPct: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  totalQuestions: number;
  timeSpentSeconds: number;
  creditsCharged: number;
  startedAt: string;
  submittedAt?: string | null;
}

export interface FocusOverviewResponse {
  success: boolean;
  selectedCategory?: string | null;
  domains?: FocusDomainSummary[];
  totalQuestionsCompleted: number;
  totalPublishedQuestions: number;
  totalSetsCompleted: number;
  totalPublishedSets: number;
  averageAccuracy: number;
  averageTimePerQuestionSeconds: number;
  totalTimeSpentSeconds: number;
  totalAttempts: number;
  currentProgressPct: number;
  continuePractice: {
    mode: 'resume' | 'start';
    attemptId: string | null;
    setId: string;
    setNumber: number;
    setTitle: string;
    difficulty: FocusChallengeTier;
    category?: string;
    remainingSeconds: number;
  } | null;
  recentAttempts: FocusSetAttemptSummary[];
  difficulties: FocusDifficultySummary[];
}

export interface FocusPracticeSetCard {
  id: string;
  slug: string;
  setNumber: number;
  difficulty: FocusChallengeTier;
  category?: string;
  title: string;
  description: string;
  durationSeconds: number;
  passingScore: number;
  questionCount: number;
  targetQuestionCount: number;
  isCompleteSet: boolean;
  /** `attempted`: started before, but no attempt was submitted in time. */
  completionStatus: 'not_started' | 'attempted' | 'in_progress' | 'completed';
  bestScore: number | null;
  previousAttemptsCount: number;
  /** Every attempt, including expired and running ones. */
  totalAttemptsCount?: number;
  activeAttemptId: string | null;
  latestAttemptId: string | null;
}

export interface FocusSetQuestionItem {
  id: string;
  questionId?: string | null;
  order: number;
  questionType: 'PROMPT' | 'MCQ' | string;
  title: string;
  promptText: string;
  instructions: string;
  hint?: string | null;
  options: Array<{ id: string; label: string }>;
  expectedCriteria: string[];
  scoringRubric?: Array<{ criterion: string; maxScore: number; description: string }>;
  maxScore: number;
}

export interface FocusSetActiveSessionResponse {
  success: boolean;
  attempt: {
    id: string;
    attemptNumber: number;
    status: string;
    startedAt: string;
    targetEndTime: string;
    durationSeconds: number;
    remainingSeconds: number;
    answers: Record<string, string>;
    markedForReview: string[];
    currentQuestionIndex: number;
  };
  set: {
    id: string;
    slug: string;
    setNumber: number;
    difficulty: FocusChallengeTier;
    category?: string;
    title: string;
    description: string;
    questionCount: number;
    targetQuestionCount: number;
  };
  pricing: {
    isFirstQuestionFree: boolean;
    paidQuestionCostAC: number;
  };
  questions: FocusSetQuestionItem[];
}

export interface FocusSetQuestionResultItem {
  setQuestionId: string;
  questionId?: string | null;
  questionType: 'PROMPT' | 'MCQ' | string;
  title: string;
  promptText: string;
  options?: Array<{ id: string; label: string }>;
  submittedAnswer: string;
  correctOptionId?: string | null;
  explanation?: string;
  isAnswered: boolean;
  isCorrect: boolean;
  score: number;
  maxScore: number;
  feedback: string;
  rubricFeedback?: Array<{ criterion: string; score: number; maxScore: number; comment: string }>;
  costAC: number;
}

export interface FocusSetResultsResponse {
  success: boolean;
  attempt: {
    id: string;
    attemptNumber: number;
    status: string;
    score: number;
    accuracyPct: number;
    correctCount: number;
    incorrectCount: number;
    /** Written answers waiting for an evaluator; not counted as correct or incorrect. */
    pendingReviewCount?: number;
    unansweredCount: number;
    totalQuestions: number;
    timeSpentSeconds: number;
    creditsCharged: number;
    startedAt: string;
    submittedAt: string | null;
    questionResults: FocusSetQuestionResultItem[];
  };
  set: {
    id: string;
    slug: string;
    setNumber: number;
    difficulty: FocusChallengeTier;
    category?: string;
    title: string;
    passingScore: number;
    durationSeconds: number;
  };
  previousAttempts: Array<{
    id: string;
    attemptNumber: number;
    score: number;
    accuracyPct: number;
    correctCount: number;
    incorrectCount: number;
    unansweredCount: number;
    totalQuestions: number;
    timeSpentSeconds: number;
    creditsCharged: number;
    submittedAt: string | null;
  }>;
}

export interface FocusAdminMappedSetBadge {
  id: string;
  title: string;
  setNumber: number;
  difficulty: FocusChallengeTier;
  isPublished: boolean;
}

export interface FocusAdminQuestionBankItem {
  id: string;
  questionId: string;
  title: string;
  description: string;
  instructions: string;
  difficulty: FocusChallengeTier;
  domain: string;
  questionType: 'MCQ' | 'PROMPT' | string;
  options: Array<{ id: string; label: string }>;
  correctOptionId?: string | null;
  explanation?: string;
  expectedCriteria: string[];
  scoringRubric: Array<{ criterion: string; maxScore: number; description: string }>;
  hint?: string | null;
  status: 'APPROVED' | 'DRAFT' | 'PENDING' | 'REJECTED' | string;
  source: string;
  createdAt: string;
  mappedSets: FocusAdminMappedSetBadge[];
}

export interface FocusAdminDifficultyDistribution {
  difficulty: FocusChallengeTier;
  totalQuestions: number;
  approvedQuestions: number;
  draftQuestions: number;
  unmappedQuestions: number;
  publishedSets: number;
  draftSets: number;
  totalSets: number;
  completeSetsCount: number;
  mappedSlots: number;
}

export interface FocusAdminDashboardResponse {
  success: boolean;
  stats: {
    totalFocusQuestions: number;
    approvedQuestions: number;
    draftQuestions: number;
    pendingQuestions: number;
    rejectedQuestions: number;
    easyQuestions: number;
    mediumQuestions: number;
    hardQuestions: number;
    publishedSets: number;
    draftSets: number;
    totalSets: number;
    assignedQuestionsCount: number;
    unmappedQuestions: number;
    unassignedQuestionsCount: number;
    activeMappedSlots: number;
  };
  capacity: {
    targetQuestionsPerSet: number;
    isUnlimited: boolean;
    publishedSets: number;
    draftSets: number;
    totalSets: number;
    activeMappedSlots: number;
  };
  distribution: FocusAdminDifficultyDistribution[];
  domains: string[];
  questions: {
    items: FocusAdminQuestionBankItem[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export interface FocusBulkImportEditableQuestion {
  title: string;
  description: string;
  instructions: string;
  difficulty: FocusChallengeTier | '';
  domain: string;
  questionType: 'MCQ' | 'PROMPT';
  options: Array<{ id: string; label: string }>;
  correctOptionId: string | null;
  explanation: string;
  expectedCriteria: string[];
  status: 'APPROVED' | 'DRAFT' | 'PENDING' | 'REJECTED';
  warnings?: string[];
}

export interface FocusBulkImportPreviewRow {
  rowNumber: number;
  status: 'VALID' | 'INVALID' | 'DUPLICATE';
  title: string;
  description?: string;
  instructions?: string;
  difficulty: string;
  domain: string;
  questionType: string;
  options?: Array<{ id: string; label: string }>;
  correctOptionId?: string | null;
  explanation?: string;
  expectedCriteria?: string[];
  targetStatus: string;
  errors: string[];
  warnings?: string[];
  needsReview?: boolean;
  duplicateOf?: string;
  normalized?: FocusBulkImportEditableQuestion;
}

export interface FocusBulkImportPreviewResponse {
  success: boolean;
  fileName?: string;
  fileFormat?: 'PDF' | 'DOC' | 'DOCX' | 'PPT' | 'PPTX' | string;
  fileSizeBytes?: number;
  extractionMethod?: 'ooxml' | 'pdf_text' | 'pdf_ocr' | 'ole2_text' | string;
  usedOcr?: boolean;
  isLikelyScannedPdf?: boolean;
  documentWarnings?: string[];
  extractedCharCount?: number;
  extractedTextSample?: string;
  totalRows: number;
  validCount: number;
  invalidCount: number;
  duplicateCount: number;
  reviewFlaggedCount?: number;
  rows: FocusBulkImportPreviewRow[];
}

export type RecycleBinItemType =
  | 'CLARITY_STREAM'
  | 'STUDY_MATERIAL'
  | 'LINKED_AI_TOOL'
  | 'CLARITY_ASSIGNMENT'
  | 'FOCUS_QUESTION_SET'
  | 'FOCUS_SET_QUESTION'
  | 'QUESTION_BANK_ITEM'
  | 'TASK';

export interface RecycleBinEntry {
  id: string;
  itemType: RecycleBinItemType;
  itemTypeLabel: string;
  itemName: string;
  originalLocation: string;
  deletedBy: string;
  deletedAt: string;
  deletionReason: string;
  originalStatus: string;
  currentStatus: 'IN_RECYCLE_BIN';
  retentionPolicy: 'LIFETIME_NEVER_EXPIRES';
  originalParentId: string | null;
  relatedSummary: string | null;
  details: Record<string, unknown>;
}

export interface ClarityCompleteStreamMaterialPayload {
  id?: string | null;
  materialType: 'PDF' | 'PPT' | 'DOC' | 'VIDEO' | 'NOTES' | 'SUMMARY' | 'LINK' | string;
  title: string;
  description?: string;
  fileFormat?: string;
  fileUrl?: string | null;
  storageKey?: string | null;
  originalFileName?: string | null;
  mimeType?: string | null;
  fileSizeBytes?: number | null;
  uploadedAt?: string | null;
  externalUrl?: string | null;
  contentBody?: string | null;
  durationLabel?: string | null;
  isPublished?: boolean;
}

export interface ClarityCompleteStreamToolPayload {
  id?: string | null;
  toolName: string;
  toolUrl: string;
  roleInCourse?: string;
  usageNotes?: string;
  isPublished?: boolean;
}

export interface ClarityCompleteStreamPayload {
  streamId?: string | null;
  slug: string;
  title: string;
  tagline?: string;
  description?: string;
  category: string;
  iconKey?: string;
  accentColor?: string;
  estimatedHours?: number;
  sortOrder?: number;
  isPublished: boolean;
  materials?: ClarityCompleteStreamMaterialPayload[];
  aiTools?: ClarityCompleteStreamToolPayload[];
}

export type {
  PromptGrade,
  CriterionDetail,
  PromptScoreBreakdown,
  PromptAnalysisResult,
  SupportedToolName,
  ToolRecommendationItem,
  ToolkitGapItem,
  ToolSuggestionResult,
} from '../services/promptToolAnalysis';
