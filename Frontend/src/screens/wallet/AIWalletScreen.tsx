import React, { useState, useEffect } from 'react';
import {
  Wallet,
  Sparkles,
  CheckCircle2,
  ExternalLink,
  Plus,
  Trash2,
  BarChart2,
  ArrowRightLeft,
  Compass,
  Briefcase,
  AlertCircle,
  X,
  Edit3,
  Save,
  Info,
  Layers,
  ShieldCheck,
  Tag,
  RefreshCw,
  Zap,
  BookOpen,
  GraduationCap,
  Rocket,
  Search,
  Lock,
  TrendingUp,
  TrendingDown,
  Clock,
  Receipt,
} from 'lucide-react';
import { useLearner, resolveAudienceMode } from '../../context/LearnerContext';
import { ENTREPRENEUR_MODE_ENABLED } from '../../config/appConfig';
import {
  MIN_COMPLETED_QUESTIONS_FOR_WALLET,
  isWalletUnlocked,
  getCompletedQuestionsCount,
} from '../../config/canonicalCurriculum';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { PageHeader } from '../../components/common/PageHeader';
import { MentorMessage } from '../../components/common/MentorMessage';
import {
  AITool,
  AudienceMode,
  TaskCategory,
  ToolFamiliarity,
  ToolRecommendation,
  ToolSearchResult,
  RequirementToolComparison,
  ToolLifecycleStatus,
} from '../../types';
import { apiClient } from '../../api/client';
import { generateWalletRecommendations } from '../../services/recommendationEngine';
import { trackLearningLoopEvent } from '../../services/learningLoop';
import { getAssessmentToolInsights } from '../../services/assessmentToolMatcher';
import { AssessmentPromptSuggestions } from './AssessmentPromptSuggestions';
import { IntelligentToolMatchingSection } from './IntelligentToolMatchingSection';
import { DomainCardsSection } from './DomainCardsSection';
import { UsageConfirmationModal } from './UsageConfirmationModal';
import { PersonalizedDomainMatchingView } from './PersonalizedDomainMatchingView';
import { MarketCatalogView } from '../catalog/MarketCatalogView';
import { MarketTierBadge } from '../../components/wallet/MarketTierBadge';
import { ConfirmRemoveModal } from '../../components/wallet/ConfirmRemoveModal';
import { ToolComparisonView } from '../../components/wallet/ToolComparisonView';
import { PromptToolAnalysisSection } from './PromptToolAnalysisSection';
import { CreditsLedgerSection } from './CreditsLedgerSection';
import { WalletOperationCard } from './WalletOperationCard';

/**
 * Startup Toolkit Gaps — capability categories identified as essential
 * for entrepreneur/venture building, clearly labeled as unintegrated capability gaps.
 * Note: Never fabricate product entries for missing catalogue items.
 */
const STARTUP_CAPABILITY_GAPS = [
  {
    title: 'Product Prototyping Tools',
    subheading: 'UI Scaffolding & Rapid Mockups',
    badge: 'CAPABILITY GAP — UNINTEGRATED',
    description:
      'Rapid interactive frontend generation, code scaffolding, and wireframe prototypes for minimum viable products.',
    statusNote:
      'Capability recognized for startup workflows; no native vendor tool is currently verified or integrated into the active AIIMS catalogue.',
  },
  {
    title: 'Customer Discovery & Outreach',
    subheading: 'Prospecting, Enrichment & Interviews',
    badge: 'CAPABILITY GAP — UNINTEGRATED',
    description:
      'B2B prospect discovery, customer interview recording/synthesis, automated outbound sequencing, and pain-point clustering.',
    statusNote:
      'Capability recognized for startup workflows; no native vendor tool is currently verified or integrated into the active AIIMS catalogue.',
  },
  {
    title: 'Payments & Company Formation',
    subheading: 'Legal Incorporation & Global Billing',
    badge: 'CAPABILITY GAP — UNINTEGRATED',
    description:
      'Entity registration, international payment gateways, recurring SaaS billing infrastructure, and compliance filings.',
    statusNote:
      'Capability recognized for startup workflows; no native vendor tool is currently verified or integrated into the active AIIMS catalogue.',
  },
  {
    title: 'Project Management & Issue Tracking',
    subheading: 'Agile Backlog & Sprint Execution',
    badge: 'CAPABILITY GAP — UNINTEGRATED',
    description:
      'Sprint roadmaps, issue prioritization, pull-request linking, and cross-functional task coordination for founding teams.',
    statusNote:
      'Capability recognized for startup workflows; no native vendor tool is currently verified or integrated into the active AIIMS catalogue.',
  },
  {
    title: 'AI Application Observability',
    subheading: 'Prompt Tracing, LLM Latency & Cost APM',
    badge: 'CAPABILITY GAP — UNINTEGRATED',
    description:
      'Production LLM tracing, prompt regression evaluations, token budget tracking, and real-time inference latency monitoring.',
    statusNote:
      'Capability recognized for startup workflows; no native vendor tool is currently verified or integrated into the active AIIMS catalogue.',
  },
];

interface AIWalletScreenProps {
  setActiveTab: (tab: string) => void;
}

export const AIWalletScreen: React.FC<AIWalletScreenProps> = ({ setActiveTab: _setActiveTab }) => {
  const {
    state,
    addToolToWallet,
    addMultipleToolsToWallet,
    removeToolFromWallet,
    updateToolFamiliarity,
    setAudienceMode,
    refreshCredits,
    refreshLearnerState,
  } = useLearner();

  const walletUnlocked = isWalletUnlocked(state);
  const completedQuestionsCount = getCompletedQuestionsCount(state);

  const currentAudienceMode: AudienceMode = resolveAudienceMode(
    state.aiWallet?.audienceMode,
    state.academicProfile?.primaryGoal || state.profile?.targetGoal
  );

  const [activeSection, setActiveSection] = useState<
    'matching' | 'wallet' | 'transactions' | 'discover' | 'compare' | 'analyze' | 'admin'
  >('matching');

  // Authoritative Wallet Ledger Dashboard State (from /api/credits/ledger)
  const [walletLedgerLoading, setWalletLedgerLoading] = useState<boolean>(true);
  const [walletLedgerError, setWalletLedgerError] = useState<string | null>(null);
  const [walletLedgerSummary, setWalletLedgerSummary] = useState<{
    balance: number | null;
    totalEarned: number;
    totalSpent: number;
    totalRefunded: number;
    totalTransactions: number;
    recentTransactions: Array<{
      id: string;
      type: string;
      category?: string;
      amount: number;
      reason?: string;
      description?: string;
      status?: string;
      source?: string;
      sourceId?: string;
      relatedTaskId?: string;
      createdAt?: string;
    }>;
  }>({
    balance: null,
    totalEarned: 0,
    totalSpent: 0,
    totalRefunded: 0,
    totalTransactions: 0,
    recentTransactions: [],
  });

  const loadWalletSummary = async () => {
    setWalletLedgerLoading(true);
    setWalletLedgerError(null);
    try {
      const res = await apiClient.getCreditsLedger({ limit: 5, skip: 0 });
      if (res && Array.isArray(res.transactions)) {
        setWalletLedgerSummary({
          balance: typeof res.balance === 'number' ? res.balance : 0,
          totalEarned: res.totalEarned ?? 0,
          totalSpent: res.totalSpent ?? 0,
          totalRefunded: res.totalRefunded ?? 0,
          totalTransactions: typeof res.total === 'number' ? res.total : res.transactions.length,
          recentTransactions: res.transactions,
        });
      } else {
        setWalletLedgerError(res?.error || 'Unable to load wallet ledger from backend.');
      }
    } catch (err: any) {
      setWalletLedgerError(err?.message || 'Unable to load wallet summary from backend.');
    } finally {
      setWalletLedgerLoading(false);
    }
  };
  const [catalog, setCatalog] = useState<AITool[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [selectedPricing, setSelectedPricing] = useState<string>('All');

  // Quick Filter for Catalog Grid
  const [catalogSearchKeyword, setCatalogSearchKeyword] = useState<string>('');

  // Transient Toast / Added-to-Wallet Notification State
  const [addedBanner, setAddedBanner] = useState<{ id: string; name: string } | null>(null);
  const [addingToolId, setAddingToolId] = useState<string | null>(null);
  const [savedNotesId, setSavedNotesId] = useState<string | null>(null);
  const [isSyncingPrompts, setIsSyncingPrompts] = useState<boolean>(false);

  // Natural Language Requirement Search State
  const [requirementQuery, setRequirementQuery] = useState<string>('');
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [searchResult, setSearchResult] = useState<ToolSearchResult | null>(null);

  // Requirement-First Comparison State
  const [comparisonRequirement, setComparisonRequirement] = useState<string>('');
  const [selectedCompareIds, setSelectedCompareIds] = useState<string[]>([
    'tool-chatgpt',
    'tool-claude',
  ]);
  const [reqComparisonData, setReqComparisonData] = useState<RequirementToolComparison | null>(
    null
  );
  const [isComparing, setIsComparing] = useState<boolean>(false);

  // Tool Detail Modal State
  const [selectedDetailTool, setSelectedDetailTool] = useState<AITool | null>(null);
  const [detailContextReason, setDetailContextReason] = useState<string | null>(null);
  const [detailEvidence, setDetailEvidence] = useState<any[]>([]);
  const [detailHistory, setDetailHistory] = useState<any[]>([]);

  // Admin & Observability State
  const [adminDashboard, setAdminDashboard] = useState<any | null>(null);
  const [adminSources, setAdminSources] = useState<any[]>([]);
  const [adminCandidates, setAdminCandidates] = useState<any[]>([]);

  const handleFetchAdminData = async () => {
    try {
      const [dash, srcRes, candRes] = await Promise.all([
        apiClient.getAdminDashboard(),
        apiClient.getAdminSources(),
        apiClient.getAdminCandidates(),
      ]);
      if (dash) setAdminDashboard(dash);
      if (srcRes && Array.isArray(srcRes.sources)) setAdminSources(srcRes.sources);
      if (candRes && Array.isArray(candRes.candidates)) setAdminCandidates(candRes.candidates);
    } catch (err) {
      console.warn('Failed to fetch admin data:', err);
    }
  };

  const handleOpenToolDetail = async (tool: AITool, reason?: string) => {
    setSelectedDetailTool(tool);
    setDetailContextReason(reason || null);
    setDetailEvidence([]);
    setDetailHistory([]);

    try {
      const [ev, hist] = await Promise.all([
        apiClient.getToolEvidence(tool.id),
        apiClient.getToolHistory(tool.id),
      ]);
      if (Array.isArray(ev)) setDetailEvidence(ev);
      if (Array.isArray(hist)) setDetailHistory(hist);
    } catch (err) {
      console.warn('Failed to fetch evidence/history:', err);
    }
  };

  // User Notes Editing State
  const [editingNotesToolId, setEditingNotesToolId] = useState<string | null>(null);
  const [notesInput, setNotesInput] = useState<string>('');

  // Toolkit Gaps State
  const [gapData, setGapData] = useState<any | null>(null);

  // D6 Manual Confirmation State
  const [confirmationModalTool, setConfirmationModalTool] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [confirmedToolIds, setConfirmedToolIds] = useState<string[]>([]);

  // Phase D Wallet Removal Confirmation State
  const [confirmRemoveTool, setConfirmRemoveTool] = useState<{ id: string; name: string } | null>(
    null
  );
  const [isRemovingTool, setIsRemovingTool] = useState<boolean>(false);

  const handleConfirmRemoveTool = async (toolId: string) => {
    setIsRemovingTool(true);
    try {
      removeToolFromWallet(toolId);
      await apiClient.removeFromWallet(toolId);
      setConfirmRemoveTool(null);
    } catch (err) {
      console.warn('Remove tool warning:', err);
      setConfirmRemoveTool(null);
    } finally {
      setIsRemovingTool(false);
    }
  };

  // Discovery Job Status State
  const [_discoveryStatus, setDiscoveryStatus] = useState<any | null>(null);
  const [isRefreshingDiscovery, setIsRefreshingDiscovery] = useState<boolean>(false);

  // Fetch Catalog & Initial Data on Mount
  useEffect(() => {
    let isMounted = true;
    setLoading(true);

    // Synchronize authoritative credits and learner state on mount
    if (refreshCredits) refreshCredits().catch(() => {});
    if (refreshLearnerState) refreshLearnerState().catch(() => {});
    loadWalletSummary();

    Promise.all([
      apiClient.getWalletCatalog(),
      apiClient.getToolkitGaps(),
      apiClient.getDiscoveryStatus(),
      apiClient.getAdminDashboard(),
      apiClient.getToolConfirmations(),
    ])
      .then(([catalogData, gaps, discStatus, dash, confRes]) => {
        if (isMounted) {
          if (Array.isArray(catalogData)) setCatalog(catalogData);
          if (gaps) setGapData(gaps);
          if (discStatus) setDiscoveryStatus(discStatus);
          if (dash) setAdminDashboard(dash);
          if (confRes && Array.isArray(confRes.confirmations)) {
            setConfirmedToolIds(confRes.confirmations.map((c: any) => c.toolId));
          }
        }
      })
      .catch((err) => console.warn('API fetch warning:', err))
      .finally(() => {
        if (isMounted) setLoading(false);
      });
    return () => {
      isMounted = false;
    };
  }, []);

  const userTools = state.aiWallet?.userTools || [];
  const _recommendations: ToolRecommendation[] = generateWalletRecommendations(state, catalog);
  const assessmentInsights = getAssessmentToolInsights(state, catalog);

  // Auto-provision AI tools based on assessment prompts ONLY if wallet is unlocked and currently empty
  useEffect(() => {
    if (
      walletUnlocked &&
      !loading &&
      catalog.length > 0 &&
      userTools.length === 0 &&
      assessmentInsights.hasAssessmentData &&
      assessmentInsights.autoAddTools.length > 0
    ) {
      addMultipleToolsToWallet(assessmentInsights.autoAddTools);
    }
  }, [
    walletUnlocked,
    loading,
    catalog.length,
    userTools.length,
    assessmentInsights,
    addMultipleToolsToWallet,
  ]);

  const categories: TaskCategory[] = [
    'Reasoning & Writing',
    'Agentic Coding',
    'Multi-Modal',
    'Research & RAG',
    'Image & Vision',
    'Data Analysis',
    'Presentation',
    'Video',
    'Automation',
  ];

  // Map user tool items to detailed catalog data
  const userToolsWithDetails = userTools.map((item) => {
    const detail = catalog.find((c) => c.id === item.toolId);
    return {
      ...item,
      name: detail?.name || item.toolId,
      description: detail?.description || 'Personal AI tool item',
      capabilities: detail?.capabilities || [],
      websiteUrl: detail?.officialWebsite || detail?.websiteUrl || '#',
      detail,
    };
  });

  // Feedback & anti-duplicate tool addition handler
  const handleAddToolWithFeedback = (tool: {
    id: string;
    name: string;
    category?: TaskCategory;
  }) => {
    if (userTools.some((t) => t.toolId === tool.id) || addingToolId === tool.id) return;
    setAddingToolId(tool.id);
    addToolToWallet(tool.id, (tool.category || 'Reasoning & Writing') as TaskCategory, 'exploring');
    setAddedBanner({ id: tool.id, name: tool.name });
    setTimeout(() => {
      setAddingToolId(null);
    }, 400);
    setTimeout(() => {
      setAddedBanner((curr) => (curr?.id === tool.id ? null : curr));
    }, 4000);
  };

  // Sync assessment recommendations with feedback
  const handleSyncPrompts = () => {
    if (isSyncingPrompts || assessmentInsights.autoAddTools.length === 0) return;
    setIsSyncingPrompts(true);
    addMultipleToolsToWallet(assessmentInsights.autoAddTools);
    setAddedBanner({
      id: 'bulk-sync',
      name: `${assessmentInsights.autoAddTools.length} Assessment Suggested Tools`,
    });
    setTimeout(() => {
      setIsSyncingPrompts(false);
    }, 600);
    setTimeout(() => {
      setAddedBanner((curr) => (curr?.id === 'bulk-sync' ? null : curr));
    }, 4000);
  };

  // Handle Natural Language Requirement Search
  const handleExecuteRequirementSearch = async (queryText?: string) => {
    const q = (queryText !== undefined ? queryText : requirementQuery).trim();
    if (!q || isSearching) return;

    setRequirementQuery(q);
    setIsSearching(true);
    try {
      const res = await apiClient.searchRequirement(q, userTools);
      setSearchResult(res);
      trackLearningLoopEvent({
        eventType: 'TOOL_SEARCHED',
        metadata: { query: q, totalMatches: res.totalMatches },
      });
    } catch (err) {
      console.error('Requirement search failed:', err);
    } finally {
      setIsSearching(false);
    }
  };

  // Handle Triggering Automated Discovery Refresh Job
  const handleTriggerDiscovery = async () => {
    setIsRefreshingDiscovery(true);
    try {
      const res = await apiClient.triggerDiscoveryJob();
      if (res && res.report) {
        setDiscoveryStatus({ status: res.report, newAndUpdatedTools: res.newAndUpdatedTools });
        const updatedCatalog = await apiClient.getWalletCatalog();
        if (Array.isArray(updatedCatalog)) setCatalog(updatedCatalog);
      }
    } catch (err) {
      console.warn('Discovery trigger error:', err);
    } finally {
      setIsRefreshingDiscovery(false);
    }
  };

  // Handle Dynamic Requirement-First Comparison
  const handleRunRequirementComparison = async () => {
    if (selectedCompareIds.length < 2) return;
    setIsComparing(true);
    try {
      const res = await apiClient.compareToolsForRequirement(
        selectedCompareIds,
        comparisonRequirement
      );
      setReqComparisonData(res);
      trackLearningLoopEvent({
        eventType: 'TOOLS_COMPARED',
        toolId: selectedCompareIds[0],
        metadata: { selectedCompareIds, requirement: comparisonRequirement },
      });
    } catch (err) {
      console.error('Comparison execution failed:', err);
    } finally {
      setIsComparing(false);
    }
  };

  const toggleSelectCompareId = (id: string) => {
    if (selectedCompareIds.includes(id)) {
      if (selectedCompareIds.length > 2) {
        setSelectedCompareIds(selectedCompareIds.filter((i) => i !== id));
      }
    } else {
      if (selectedCompareIds.length < 4) {
        setSelectedCompareIds([...selectedCompareIds, id]);
      }
    }
  };

  const handleOpenDetailModal = async (tool: AITool, contextReason?: string) => {
    setSelectedDetailTool(tool);
    setDetailContextReason(contextReason || null);
    setDetailEvidence([]);
    setDetailHistory([]);
    trackLearningLoopEvent({
      eventType: 'TOOL_EXPLORED_DETAIL',
      toolId: tool.id,
      category: tool.category,
    });

    try {
      const [ev, hist] = await Promise.all([
        apiClient.getToolEvidence(tool.id),
        apiClient.getToolHistory(tool.id),
      ]);
      if (Array.isArray(ev)) setDetailEvidence(ev);
      if (Array.isArray(hist)) setDetailHistory(hist);
    } catch (err) {
      console.warn('Failed to fetch evidence/history:', err);
    }
  };

  const handleSaveNotes = (toolId: string) => {
    const currentTool = userTools.find((t) => t.toolId === toolId);
    if (currentTool) {
      updateToolFamiliarity(toolId, currentTool.familiarity, notesInput);
      setSavedNotesId(toolId);
      setTimeout(() => {
        setSavedNotesId((curr) => (curr === toolId ? null : curr));
      }, 2500);
    }
    setEditingNotesToolId(null);
  };

  const getFamiliarityBadgeVariant = (fam: ToolFamiliarity) => {
    switch (fam) {
      case 'mastered':
        return 'success';
      case 'proficient':
        return 'cyan';
      case 'practicing':
        return 'warning';
      case 'exploring':
      default:
        return 'purple';
    }
  };

  const getFamiliarityLabel = (fam: ToolFamiliarity) => {
    switch (fam) {
      case 'mastered':
        return 'Mastered';
      case 'proficient':
        return 'Proficient';
      case 'practicing':
        return 'Practicing';
      case 'exploring':
      default:
        return 'Exploring';
    }
  };

  const getStatusBadge = (status: ToolLifecycleStatus) => {
    if (status === 'NEW')
      return (
        <Badge variant="success" size="sm" icon={<Sparkles size={10} />}>
          NEW
        </Badge>
      );
    if (status === 'RECENTLY_UPDATED' || status === 'UPDATED')
      return (
        <Badge variant="cyan" size="sm" icon={<Zap size={10} />}>
          RECENTLY UPDATED
        </Badge>
      );
    return null;
  };

  const newAndUpdatedTools = catalog.filter(
    (t) => t.status === 'NEW' || t.status === 'RECENTLY_UPDATED' || t.status === 'UPDATED'
  );

  if (!walletUnlocked) {
    const progressPercent = Math.min(
      100,
      Math.round((completedQuestionsCount / MIN_COMPLETED_QUESTIONS_FOR_WALLET) * 100)
    );
    return (
      <div
        style={{
          maxWidth: '840px',
          margin: '40px auto',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          gap: '24px',
          padding: '40px 24px',
        }}
      >
        <div
          style={{
            width: '72px',
            height: '72px',
            borderRadius: '50%',
            background: 'rgba(239, 68, 68, 0.12)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#EF4444',
          }}
        >
          <Lock size={36} />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxWidth: '540px' }}>
          <Badge variant="warning" style={{ alignSelf: 'center' }}>
            Stage 05 • Locked Workspace
          </Badge>
          <h2
            style={{
              fontSize: '24px',
              fontWeight: 800,
              margin: 0,
              color: 'var(--aiims-text-heading)',
            }}
          >
            AI Wallet is Locked
          </h2>
          <p
            style={{
              fontSize: '14px',
              color: 'var(--aiims-text-muted)',
              lineHeight: 1.6,
              margin: 0,
            }}
          >
            To unlock your personalized AI Tools workspace, complete at least{' '}
            {MIN_COMPLETED_QUESTIONS_FOR_WALLET} question attempts across Clarity and Focus. Your AI
            Credit Balance and Transaction Ledger remain accessible anytime under AI Wallet /
            Credits.
          </p>
        </div>

        {/* Progress Card */}
        <Surface
          variant="bordered"
          style={{
            width: '100%',
            maxWidth: '500px',
            padding: '24px',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
            borderRadius: '16px',
            border: '1px solid var(--aiims-border-subtle)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span
              style={{ fontSize: '13px', fontWeight: 700, color: 'var(--aiims-text-secondary)' }}
            >
              Unlock Progress
            </span>
            <span style={{ fontSize: '13px', fontWeight: 800, color: '#5B4BFF' }}>
              {completedQuestionsCount} of {MIN_COMPLETED_QUESTIONS_FOR_WALLET} Questions Completed
            </span>
          </div>

          <div
            style={{
              width: '100%',
              height: '10px',
              borderRadius: '999px',
              background: 'var(--aiims-bg-subtle, #F1F5F9)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                width: `${progressPercent}%`,
                height: '100%',
                background: 'linear-gradient(90deg, #5B4BFF 0%, #7C3AED 100%)',
                borderRadius: '999px',
                transition: 'width 0.4s ease',
              }}
            />
          </div>

          <p style={{ fontSize: '12px', color: 'var(--aiims-text-muted)', margin: 0 }}>
            {MIN_COMPLETED_QUESTIONS_FOR_WALLET - completedQuestionsCount > 0
              ? `Complete ${MIN_COMPLETED_QUESTIONS_FOR_WALLET - completedQuestionsCount} more question attempt(s) to automatically unlock AI Wallet.`
              : 'Threshold reached! Wallet is ready to unlock.'}
          </p>
        </Surface>

        {/* Action CTAs */}
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', justifyContent: 'center' }}>
          <Button variant="primary" onClick={() => _setActiveTab('credits')}>
            View AI Wallet &amp; Credits
          </Button>
          <Button variant="outline" onClick={() => _setActiveTab('clarity')}>
            Go to Clarity
          </Button>
          <Button variant="outline" onClick={() => _setActiveTab('focus')}>
            Go to Focus
          </Button>
          <Button variant="ghost" onClick={() => _setActiveTab('home')}>
            Back to Home
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        maxWidth: '1120px',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '24px',
      }}
    >
      {/* Top Page Header */}
      <PageHeader
        icon={<Wallet style={{ width: '24px', height: '24px', color: 'var(--aiims-primary)' }} />}
        title="AI Wallet & Tool Intelligence"
        description="Authoritative AI credit balance, transaction activity, verified tool discovery, natural language requirement matching, and personal toolkit layer."
        action={
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
            <Badge variant="warning" icon={<Zap size={12} />}>
              {walletLedgerLoading &&
              walletLedgerSummary.balance === null &&
              typeof state.credits?.balance !== 'number' &&
              typeof state.profile?.aiimsCredits !== 'number'
                ? 'Loading...'
                : walletLedgerError &&
                    walletLedgerSummary.balance === null &&
                    typeof state.credits?.balance !== 'number' &&
                    typeof state.profile?.aiimsCredits !== 'number'
                  ? 'Balance unavailable'
                  : `${(
                      walletLedgerSummary.balance ??
                      (typeof state.credits?.balance === 'number'
                        ? state.credits.balance
                        : state.profile?.aiimsCredits) ??
                      0
                    ).toLocaleString()} AC`}
            </Badge>
            <Badge variant="primary" icon={<Briefcase size={12} />}>
              {userTools.length} Tools in Wallet
            </Badge>
            <Badge variant="cyan" icon={<Sparkles size={12} />}>
              {catalog.length} Verified Tools
            </Badge>
          </div>
        }
      />

      {/* Real-Time AI Wallet Financial & Activity Dashboard */}
      <Surface variant="bordered" radius="lg" padding="md">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '10px',
            marginBottom: '14px',
          }}
        >
          <div>
            <div
              style={{
                fontSize: '11px',
                fontWeight: 800,
                color: 'var(--aiims-primary)',
                letterSpacing: '0.6px',
                textTransform: 'uppercase',
              }}
            >
              AI WALLET OVERVIEW
            </div>
            <div style={{ fontSize: '15px', fontWeight: 800, color: 'var(--aiims-text-heading)' }}>
              Credits, Activity &amp; Available Services
            </div>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <Button
              variant="outline"
              size="sm"
              disabled={walletLedgerLoading}
              icon={<RefreshCw size={13} className={walletLedgerLoading ? 'spin' : ''} />}
              onClick={loadWalletSummary}
            >
              {walletLedgerLoading ? 'Syncing...' : 'Refresh Wallet'}
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={<Receipt size={13} />}
              onClick={() => setActiveSection('transactions')}
            >
              View Full Transactions ({walletLedgerSummary.totalTransactions})
            </Button>
          </div>
        </div>

        {walletLedgerError && (
          <div
            role="alert"
            style={{
              padding: '10px 14px',
              borderRadius: '10px',
              backgroundColor: 'var(--aiims-card-rose-bg, #fff1f2)',
              border: '1px solid var(--aiims-card-rose-border, #fecdd3)',
              color: 'var(--aiims-card-rose-text, #be123c)',
              fontSize: '12.5px',
              fontWeight: 700,
              marginBottom: '12px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '10px',
            }}
          >
            <span>{walletLedgerError}</span>
            <Button variant="ghost" size="sm" onClick={loadWalletSummary}>
              Retry
            </Button>
          </div>
        )}

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: '12px',
            marginBottom: '14px',
          }}
        >
          <div
            style={{
              padding: '12px 14px',
              borderRadius: '12px',
              backgroundColor: 'var(--aiims-card-banner-bg)',
              border: '1px solid var(--aiims-border-card)',
            }}
          >
            <div style={{ fontSize: '11px', fontWeight: 800, color: 'var(--aiims-primary)' }}>
              CURRENT BALANCE
            </div>
            <div
              style={{
                fontSize: '22px',
                fontWeight: 800,
                color: 'var(--aiims-text-heading)',
                marginTop: '4px',
              }}
            >
              {walletLedgerLoading && walletLedgerSummary.balance === null
                ? 'Loading...'
                : walletLedgerError && walletLedgerSummary.balance === null
                  ? 'Unavailable'
                  : `${(walletLedgerSummary.balance ?? 0).toLocaleString()} AC`}
            </div>
          </div>

          <div
            style={{
              padding: '12px 14px',
              borderRadius: '12px',
              backgroundColor: 'var(--aiims-tint-emerald-bg)',
              border: '1px solid var(--aiims-tint-emerald-border)',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '11px',
                fontWeight: 800,
                color: 'var(--aiims-tint-emerald-text)',
              }}
            >
              <TrendingUp size={13} /> TOTAL CREDITS EARNED
            </div>
            <div
              style={{
                fontSize: '22px',
                fontWeight: 800,
                color: 'var(--aiims-tint-emerald-text)',
                marginTop: '4px',
              }}
            >
              {walletLedgerLoading && walletLedgerSummary.balance === null
                ? 'Loading...'
                : walletLedgerError && walletLedgerSummary.balance === null
                  ? '—'
                  : `+${walletLedgerSummary.totalEarned.toLocaleString()} AC`}
            </div>
          </div>

          <div
            style={{
              padding: '12px 14px',
              borderRadius: '12px',
              backgroundColor: 'var(--aiims-tint-amber-bg)',
              border: '1px solid var(--aiims-tint-amber-border)',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '11px',
                fontWeight: 800,
                color: 'var(--aiims-tint-amber-text)',
              }}
            >
              <TrendingDown size={13} /> TOTAL CREDITS USED
            </div>
            <div
              style={{
                fontSize: '22px',
                fontWeight: 800,
                color: 'var(--aiims-tint-amber-text)',
                marginTop: '4px',
              }}
            >
              {walletLedgerLoading && walletLedgerSummary.balance === null
                ? 'Loading...'
                : walletLedgerError && walletLedgerSummary.balance === null
                  ? '—'
                  : `-${walletLedgerSummary.totalSpent.toLocaleString()} AC`}
            </div>
          </div>

          <div
            style={{
              padding: '12px 14px',
              borderRadius: '12px',
              backgroundColor: 'var(--aiims-bg-card-subtle)',
              border: '1px solid var(--aiims-border-card)',
            }}
          >
            <div
              style={{ fontSize: '11px', fontWeight: 800, color: 'var(--aiims-text-secondary)' }}
            >
              AVAILABLE TOOLS &amp; STACK
            </div>
            <div
              style={{
                fontSize: '22px',
                fontWeight: 800,
                color: 'var(--aiims-text-heading)',
                marginTop: '4px',
              }}
            >
              {catalog.length} Services
            </div>
            <div style={{ fontSize: '11px', color: 'var(--aiims-text-muted)' }}>
              {userTools.length} saved in your wallet
            </div>
          </div>
        </div>

        {/* Recent Transactions Preview */}
        <div
          style={{
            borderTop: '1px solid var(--aiims-border-card)',
            paddingTop: '12px',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '8px',
            }}
          >
            <span
              style={{
                fontSize: '12px',
                fontWeight: 800,
                color: 'var(--aiims-text-heading)',
              }}
            >
              Recent Transactions
            </span>
            <span style={{ fontSize: '11.5px', color: 'var(--aiims-text-muted)' }}>
              Authoritative PostgreSQL ledger
            </span>
          </div>

          {walletLedgerLoading && walletLedgerSummary.recentTransactions.length === 0 ? (
            <div style={{ fontSize: '12.5px', color: 'var(--aiims-text-muted)', padding: '8px 0' }}>
              Loading recent transactions...
            </div>
          ) : walletLedgerSummary.recentTransactions.length === 0 ? (
            <div
              style={{
                fontSize: '12.5px',
                color: 'var(--aiims-text-muted)',
                padding: '10px 12px',
                borderRadius: '8px',
                backgroundColor: 'var(--aiims-bg-card-subtle)',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <Clock size={14} />
              <span>No wallet transactions recorded yet.</span>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {walletLedgerSummary.recentTransactions.slice(0, 4).map((tx, idx) => {
                const isCredit = tx.type === 'EARN' || tx.type === 'REFUND';
                const txLabel = tx.reason || tx.description || 'Credit transaction';
                return (
                  <div
                    key={tx.id || idx}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '8px 12px',
                      borderRadius: '8px',
                      backgroundColor: 'var(--aiims-bg-card-subtle)',
                      fontSize: '12.5px',
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div
                        style={{
                          fontWeight: 700,
                          color: 'var(--aiims-text-heading)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {txLabel}
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--aiims-text-muted)' }}>
                        {tx.type === 'SPEND' ? 'Debit' : 'Credit'} • {tx.status || 'COMPLETED'} •{' '}
                        {tx.createdAt ? new Date(tx.createdAt).toLocaleDateString() : '—'}
                        {tx.relatedTaskId || tx.sourceId
                          ? ` • Ref: ${tx.relatedTaskId || tx.sourceId}`
                          : ''}
                      </div>
                    </div>
                    <span
                      style={{
                        fontWeight: 800,
                        whiteSpace: 'nowrap',
                        color: isCredit
                          ? 'var(--aiims-tint-emerald-text)'
                          : 'var(--aiims-tint-amber-text)',
                      }}
                    >
                      {tx.amount === 0
                        ? '0 AC'
                        : `${tx.type === 'SPEND' ? '-' : '+'}${Math.abs(tx.amount)} AC`}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Surface>

      {/* Transient Toast / Feedback Banner */}
      {addedBanner && (
        <div
          role="status"
          aria-live="polite"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 18px',
            borderRadius: '12px',
            backgroundColor: 'var(--aiims-tint-emerald-bg)',
            border: '1px solid var(--aiims-tint-emerald-border)',
            color: 'var(--aiims-tint-emerald-text)',
            boxShadow: 'var(--aiims-shadow-card)',
            fontSize: '13.5px',
            fontWeight: 700,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <CheckCircle2 size={18} style={{ color: 'var(--aiims-tint-emerald-text)' }} />
            <span>
              Successfully added <strong>{addedBanner.name}</strong> to your AI Wallet!
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <button
              type="button"
              onClick={() => setActiveSection('wallet')}
              style={{
                border: 'none',
                backgroundColor: 'transparent',
                color: 'var(--aiims-tint-emerald-text)',
                fontWeight: 800,
                textDecoration: 'underline',
                cursor: 'pointer',
                fontSize: '12.5px',
              }}
            >
              View in My Wallet →
            </button>
            <button
              type="button"
              onClick={() => setAddedBanner(null)}
              aria-label="Dismiss notification"
              style={{
                border: 'none',
                background: 'transparent',
                color: 'var(--aiims-tint-emerald-text)',
                cursor: 'pointer',
                padding: '2px',
                display: 'flex',
                alignItems: 'center',
              }}
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      {/* Accessible Audience Mode Switcher Bar */}
      <div
        role="region"
        aria-label="Audience Lens Switcher"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
          backgroundColor: 'var(--aiims-bg-card)',
          padding: '12px 18px',
          borderRadius: '16px',
          border: '1px solid var(--aiims-border-card)',
          boxShadow: 'var(--aiims-shadow-card)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div
            style={{
              width: '38px',
              height: '38px',
              borderRadius: '10px',
              backgroundColor:
                currentAudienceMode === 'entrepreneur'
                  ? 'var(--aiims-tint-emerald-bg)'
                  : 'var(--aiims-primary-light)',
              color:
                currentAudienceMode === 'entrepreneur'
                  ? 'var(--aiims-tint-emerald-text)'
                  : 'var(--aiims-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow:
                currentAudienceMode === 'entrepreneur'
                  ? '0 2px 6px rgba(16, 185, 129, 0.2)'
                  : '0 2px 6px rgba(99, 102, 241, 0.2)',
            }}
          >
            {currentAudienceMode === 'entrepreneur' ? (
              <Rocket size={20} />
            ) : (
              <GraduationCap size={20} />
            )}
          </div>
          <div>
            <div
              style={{
                fontSize: '11px',
                fontWeight: 800,
                color: 'var(--aiims-primary)',
                letterSpacing: '0.6px',
                textTransform: 'uppercase',
              }}
            >
              AUDIENCE LENS
            </div>
            <div
              style={{ fontSize: '13.5px', fontWeight: 800, color: 'var(--aiims-text-heading)' }}
            >
              {currentAudienceMode === 'entrepreneur'
                ? 'Entrepreneur / Startup Track'
                : 'Student / Academic Track'}
              <span
                style={{
                  fontSize: '12px',
                  color: 'var(--aiims-text-muted)',
                  fontWeight: 500,
                  marginLeft: '8px',
                }}
              >
                {currentAudienceMode === 'entrepreneur'
                  ? '— Prioritizing market validation, MVPs, client acquisition & venture ops'
                  : '— Prioritizing coursework, academic projects, study efficiency & exam prep'}
              </span>
            </div>
          </div>
        </div>

        <div
          role="radiogroup"
          aria-label="Target audience lens"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            backgroundColor: 'var(--aiims-bg-card-subtle)',
            padding: '4px',
            borderRadius: '12px',
            gap: '4px',
          }}
        >
          <button
            type="button"
            role="radio"
            aria-checked={currentAudienceMode === 'student'}
            onClick={() => setAudienceMode('student')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 14px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor:
                currentAudienceMode === 'student' ? 'var(--aiims-bg-card)' : 'transparent',
              color:
                currentAudienceMode === 'student'
                  ? 'var(--aiims-primary)'
                  : 'var(--aiims-text-muted)',
              fontWeight: currentAudienceMode === 'student' ? 800 : 600,
              fontSize: '12.5px',
              fontFamily: "'Nunito', sans-serif",
              cursor: 'pointer',
              boxShadow: currentAudienceMode === 'student' ? 'var(--aiims-shadow-card)' : 'none',
              transition: 'all 0.15s ease',
            }}
          >
            <GraduationCap size={15} />
            <span>Student</span>
          </button>

          {ENTREPRENEUR_MODE_ENABLED && (
            <button
              type="button"
              role="radio"
              aria-checked={currentAudienceMode === 'entrepreneur'}
              onClick={() => setAudienceMode('entrepreneur')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 14px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor:
                  currentAudienceMode === 'entrepreneur' ? 'var(--aiims-bg-card)' : 'transparent',
                color:
                  currentAudienceMode === 'entrepreneur'
                    ? 'var(--aiims-tint-emerald-text)'
                    : 'var(--aiims-text-muted)',
                fontWeight: currentAudienceMode === 'entrepreneur' ? 800 : 600,
                fontSize: '12.5px',
                fontFamily: "'Nunito', sans-serif",
                cursor: 'pointer',
                boxShadow:
                  currentAudienceMode === 'entrepreneur' ? 'var(--aiims-shadow-card)' : 'none',
                transition: 'all 0.15s ease',
              }}
            >
              <Rocket size={15} />
              <span>Entrepreneur</span>
            </button>
          )}
        </div>
      </div>

      {/* AI Mentor Advice Banner */}
      <MentorMessage
        title={
          currentAudienceMode === 'entrepreneur'
            ? 'AIIMS VENTURE INTELLIGENCE'
            : 'AIIMS TOOL INTELLIGENCE'
        }
        message={
          currentAudienceMode === 'entrepreneur'
            ? `"Describe your startup requirement in natural language below. AIIMS matches verified AI tools optimized for rapid market validation, MVP prototyping, customer discovery, and venture execution."`
            : `"Describe what you want to accomplish in natural language below. AIIMS continuously discovers and verifies new tools across the AI ecosystem to match your coursework, projects, and research."`
        }
      />

      {/* Primary Section Navigation Tabs */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '8px',
          backgroundColor: 'var(--aiims-bg-card)',
          padding: '6px',
          borderRadius: '16px',
          border: '1px solid var(--aiims-border-card)',
          boxShadow: 'var(--aiims-shadow-card)',
        }}
      >
        {[
          {
            id: 'matching',
            label: '1. Personalized Tool Matching',
            icon: Sparkles,
            badge: undefined,
          },
          { id: 'wallet', label: '2. My Tool Stack', icon: Wallet, badge: `${userTools.length}` },
          {
            id: 'transactions',
            label: '3. Credits & Transactions',
            icon: Receipt,
            badge: `${walletLedgerSummary.totalTransactions}`,
          },
          {
            id: 'discover',
            label:
              state.profile?.role === 'admin'
                ? '4. 33 Domain Cards & Catalog'
                : '4. 33 Domain Cards & Explorer',
            icon: Compass,
            badge: '33',
          },
          { id: 'compare', label: '5. Task Comparison', icon: ArrowRightLeft, badge: undefined },
          { id: 'analyze', label: '6. Prompt Analysis', icon: Sparkles, badge: undefined },
          ...(state.profile?.role === 'admin'
            ? [
                {
                  id: 'admin',
                  label: '7. Pipeline',
                  icon: ShieldCheck,
                  badge: adminDashboard ? `${adminDashboard.pendingCandidates || 0}` : undefined,
                },
              ]
            : []),
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeSection === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveSection(tab.id as any)}
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                padding: '10px 16px',
                borderRadius: '12px',
                border: 'none',
                backgroundColor: isActive ? 'var(--aiims-primary)' : 'transparent',
                color: isActive ? '#ffffff' : 'var(--aiims-text-muted)',
                fontWeight: isActive ? 800 : 600,
                fontSize: '13px',
                fontFamily: "'Nunito', sans-serif",
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              <Icon size={16} />
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 800,
                    padding: '2px 7px',
                    borderRadius: '9999px',
                    backgroundColor: isActive
                      ? 'rgba(255,255,255,0.25)'
                      : 'var(--aiims-card-banner-bg)',
                    color: isActive ? '#ffffff' : 'var(--aiims-primary)',
                  }}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* ========================================================================= */}
      {/* SECTION: INTELLIGENT TOOL MATCHING */}
      {/* ========================================================================= */}
      {activeSection === 'matching' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          <PersonalizedDomainMatchingView
            onAddTool={handleAddToolWithFeedback}
            onOpenConfirmation={(t) => setConfirmationModalTool(t)}
            userToolIds={userTools.map((t) => t.toolId)}
            confirmedToolIds={confirmedToolIds}
          />
          <IntelligentToolMatchingSection
            catalog={catalog}
            userTools={userTools}
            onAddTool={handleAddToolWithFeedback}
            onOpenToolDetail={handleOpenToolDetail}
            currentAudienceMode={currentAudienceMode}
          />
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 1: REQUIREMENT SEARCH & DISCOVER */}
      {/* ========================================================================= */}
      {activeSection === 'discover' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {/* 33 Domain Cards Discovery & Capability Gaps Section */}
          <DomainCardsSection
            onAddTool={handleAddToolWithFeedback}
            onOpenConfirmation={(t) => setConfirmationModalTool(t)}
            onOpenToolDetail={handleOpenToolDetail}
            userToolIds={userTools.map((t) => t.toolId)}
            userTools={userToolsWithDetails}
            confirmedToolIds={confirmedToolIds}
            catalog={catalog}
          />
          {/* HERO NATURAL-LANGUAGE REQUIREMENT BOX */}
          <Surface variant="gradient-hero" radius="lg" padding="lg">
            <div style={{ marginBottom: '16px' }}>
              <div
                style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  color: '#4f46e5',
                  letterSpacing: '1px',
                  textTransform: 'uppercase',
                  marginBottom: '4px',
                }}
              >
                {currentAudienceMode === 'entrepreneur'
                  ? 'STARTUP & VENTURE AI TOOL MATCHING'
                  : 'ACADEMIC & LEARNING AI TOOL MATCHING'}
              </div>
              <h2
                style={{
                  fontSize: '22px',
                  fontWeight: 800,
                  color: 'var(--aiims-text-heading)',
                  margin: '0 0 6px',
                  fontFamily: "'Plus Jakarta Sans', sans-serif",
                }}
              >
                {currentAudienceMode === 'entrepreneur'
                  ? 'What startup milestone or task are you executing?'
                  : 'What are you trying to accomplish?'}
              </h2>
              <p
                style={{
                  fontSize: '13.5px',
                  color: 'var(--aiims-primary)',
                  margin: 0,
                  fontWeight: 500,
                }}
              >
                {currentAudienceMode === 'entrepreneur'
                  ? 'Describe your venture, product, or go-to-market task in plain English. AIIMS matches verified AI tools.'
                  : 'Describe your study, coursework, or research task in plain English. AIIMS extracts intent, domains, constraints, and ranks verified AI tools.'}
              </p>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ position: 'relative' }}>
                <textarea
                  rows={3}
                  value={requirementQuery}
                  onChange={(e) => setRequirementQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      if (!isSearching && requirementQuery.trim()) {
                        handleExecuteRequirementSearch();
                      }
                    }
                  }}
                  placeholder={
                    currentAudienceMode === 'entrepreneur'
                      ? 'e.g. I need an AI tool to draft customer interview questions and extract pain points from transcripts...'
                      : 'e.g. I need a free AI tool that can analyze a 100-page academic paper and generate review notes...'
                  }
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    borderRadius: '12px',
                    border: '1px solid var(--aiims-border-card-hover)',
                    padding: '14px 16px',
                    fontSize: '14px',
                    fontFamily: "'Nunito', sans-serif",
                    color: 'var(--aiims-input-text)',
                    outline: 'none',
                    backgroundColor: 'var(--aiims-input-bg)',
                    boxShadow: 'var(--aiims-shadow-card)',
                  }}
                />
                <div
                  style={{
                    fontSize: '11px',
                    color: 'var(--aiims-text-muted)',
                    textAlign: 'right',
                    marginTop: '2px',
                  }}
                >
                  Tip: Press Enter to match tools (Shift+Enter for newline)
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '12px',
                }}
              >
                {/* Example Query Quick Chips */}
                <div
                  style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}
                >
                  <span
                    style={{ fontSize: '11px', fontWeight: 700, color: 'var(--aiims-text-muted)' }}
                  >
                    Try:
                  </span>
                  {(currentAudienceMode === 'entrepreneur'
                    ? [
                        'Rapid MVP prototyping',
                        'Competitor & market research',
                        'Investor pitch deck generator',
                        'AI customer support automation',
                        'Cold outreach & lead generation',
                      ]
                    : [
                        'Analyze a 100-page PDF',
                        'Free AI for college presentation',
                        'Study notes & exam summarizer',
                        'Python debugging assistant',
                        'Telugu voice generation',
                      ]
                  ).map((chip, idx) => (
                    <button
                      key={idx}
                      onClick={() => handleExecuteRequirementSearch(chip)}
                      style={{
                        padding: '4px 10px',
                        borderRadius: '9999px',
                        border: '1px solid var(--aiims-border-card-hover)',
                        backgroundColor: 'var(--aiims-bg-card)',
                        color: 'var(--aiims-primary)',
                        fontSize: '11px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {chip}
                    </button>
                  ))}
                </div>

                <Button
                  variant="violet"
                  size="md"
                  icon={
                    isSearching ? <RefreshCw size={14} className="spin" /> : <Sparkles size={14} />
                  }
                  disabled={isSearching || !requirementQuery.trim()}
                  onClick={() => handleExecuteRequirementSearch()}
                >
                  {isSearching ? 'Understanding Intent...' : 'Find Relevant Tools'}
                </Button>
              </div>
            </div>
          </Surface>

          {/* SEARCH LOADING INDICATOR */}
          {isSearching && (
            <Surface
              variant="bordered"
              radius="lg"
              padding="lg"
              style={{ borderLeft: '5px solid var(--aiims-primary)', textAlign: 'center' }}
            >
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '12px',
                  padding: '24px 0',
                }}
              >
                <RefreshCw size={28} className="spin" style={{ color: 'var(--aiims-primary)' }} />
                <div>
                  <div
                    style={{
                      fontSize: '15px',
                      fontWeight: 800,
                      color: 'var(--aiims-text-heading)',
                      marginBottom: '4px',
                    }}
                  >
                    Understanding Intent & Matching Ecosystem Tools...
                  </div>
                  <p style={{ fontSize: '13px', color: 'var(--aiims-text-secondary)', margin: 0 }}>
                    Analyzing task domain, evaluating constraints, and ranking verified models
                    against "{requirementQuery}"
                  </p>
                </div>
              </div>
            </Surface>
          )}

          {/* INTENT BREAKDOWN & MATCH RESULTS PANEL */}
          {searchResult &&
            !isSearching &&
            (searchResult.matches.length === 0 ? (
              <Surface
                variant="bordered"
                radius="lg"
                padding="lg"
                style={{
                  borderLeft: '5px solid var(--aiims-warning, #f59e0b)',
                  textAlign: 'center',
                }}
              >
                <AlertCircle
                  size={36}
                  style={{ color: 'var(--aiims-tint-amber-text, #f59e0b)', margin: '0 auto 12px' }}
                />
                <h3
                  style={{
                    fontSize: '17px',
                    fontWeight: 800,
                    color: 'var(--aiims-text-heading)',
                    margin: '0 0 6px',
                  }}
                >
                  No High-Confidence Tool Matches Found
                </h3>
                <p
                  style={{
                    fontSize: '13px',
                    color: 'var(--aiims-text-secondary)',
                    maxWidth: '540px',
                    margin: '0 auto 16px',
                    lineHeight: 1.5,
                  }}
                >
                  We could not find verified tools specifically matching "{requirementQuery}". Try
                  using broader keywords (e.g. "presentation", "coding", "notes") or browse the
                  verified category catalog below.
                </p>
                <div style={{ display: 'flex', justifyContent: 'center', gap: '8px' }}>
                  <Button variant="outline" size="sm" onClick={() => setSearchResult(null)}>
                    Dismiss
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      setRequirementQuery('');
                      setSearchResult(null);
                    }}
                  >
                    Clear Search
                  </Button>
                </div>
              </Surface>
            ) : (
              <Surface
                variant="bordered"
                radius="lg"
                padding="lg"
                style={{ borderLeft: '5px solid var(--aiims-primary)' }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: '16px',
                  }}
                >
                  <div>
                    <div
                      style={{
                        fontSize: '11px',
                        fontWeight: 800,
                        color: 'var(--aiims-primary)',
                        letterSpacing: '0.8px',
                        textTransform: 'uppercase',
                        marginBottom: '2px',
                      }}
                    >
                      TOOLS FOR YOUR REQUIREMENT
                    </div>
                    <h3
                      style={{
                        fontSize: '18px',
                        fontWeight: 800,
                        color: 'var(--aiims-text-heading)',
                        margin: 0,
                      }}
                    >
                      {searchResult.intent.primaryGoal ||
                        searchResult.intent.task ||
                        'Requirement Matching'}
                    </h3>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Badge variant="purple" icon={<Sparkles size={12} />}>
                      {searchResult.totalMatches} Verified Matches
                    </Badge>
                    <button
                      onClick={() => setSearchResult(null)}
                      title="Close search results"
                      aria-label="Close search results"
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: 'var(--aiims-text-muted)',
                        cursor: 'pointer',
                        padding: '4px',
                        display: 'flex',
                        alignItems: 'center',
                        borderRadius: '6px',
                      }}
                    >
                      <X size={18} />
                    </button>
                  </div>
                </div>

                {/* Extracted Intent Badges */}
                <div
                  style={{
                    display: 'flex',
                    gap: '8px',
                    flexWrap: 'wrap',
                    marginBottom: '20px',
                    padding: '10px 14px',
                    backgroundColor: 'var(--aiims-bg-subtle)',
                    borderRadius: '10px',
                    border: '1px solid var(--aiims-border-subtle)',
                  }}
                >
                  <span
                    style={{ fontSize: '11px', fontWeight: 700, color: 'var(--aiims-text-muted)' }}
                  >
                    Primary Domain:
                  </span>
                  {(searchResult.intent.domain || []).map((d: string, i: number) => (
                    <Badge key={i} variant="cyan" size="sm">
                      {d}
                    </Badge>
                  ))}
                  {searchResult.intent.tasks && searchResult.intent.tasks.length > 0 && (
                    <Badge variant="purple" size="sm">
                      Tasks: {searchResult.intent.tasks.join(', ')}
                    </Badge>
                  )}
                  {searchResult.intent.constraints?.freeOnly && (
                    <Badge variant="success" size="sm">
                      ✓ Free Tier / No Cost
                    </Badge>
                  )}
                  {searchResult.intent.constraints?.language && (
                    <Badge variant="warning" size="sm">
                      Language:{' '}
                      {Array.isArray(searchResult.intent.constraints.language)
                        ? searchResult.intent.constraints.language.join(', ')
                        : searchResult.intent.constraints.language}
                    </Badge>
                  )}
                  {searchResult.intent.knownTools && searchResult.intent.knownTools.length > 0 && (
                    <Badge variant="purple" size="sm">
                      Reference Tool: {searchResult.intent.knownTools.join(', ')}
                    </Badge>
                  )}
                </div>

                {/* Tool Combinations Workflow (if present for multi-intent queries) */}
                {searchResult.toolCombinations && searchResult.toolCombinations.length > 0 && (
                  <div
                    style={{
                      marginBottom: '20px',
                      padding: '14px 16px',
                      backgroundColor: 'var(--aiims-card-banner-bg)',
                      borderRadius: '12px',
                      border: '1px solid var(--aiims-card-banner-border)',
                    }}
                  >
                    <div
                      style={{
                        fontSize: '12px',
                        fontWeight: 800,
                        color: 'var(--aiims-primary)',
                        marginBottom: '4px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                      }}
                    >
                      <Layers size={14} /> SUGGESTED MULTI-TOOL WORKFLOW
                    </div>
                    <div
                      style={{
                        fontSize: '13px',
                        fontWeight: 700,
                        color: 'var(--aiims-text-heading)',
                        marginBottom: '4px',
                      }}
                    >
                      {searchResult.toolCombinations[0].workflowTitle}
                    </div>
                    <p
                      style={{
                        fontSize: '12px',
                        color: 'var(--aiims-text-secondary)',
                        margin: 0,
                        lineHeight: 1.5,
                      }}
                    >
                      {searchResult.toolCombinations[0].explanation}
                    </p>
                  </div>
                )}

                {/* Search Result Matches Cards Grid */}
                <div
                  className="aiims-card-grid"
                  style={{
                    gridTemplateColumns:
                      'repeat(auto-fill, minmax(var(--aiims-card-min-width-desktop, 260px), 1fr))',
                  }}
                >
                  {searchResult.matches.map((resItem) => {
                    const tool = resItem.tool;
                    const isAlreadyInWallet = userTools.some((t) => t.toolId === tool.id);
                    const isSelectedForCompare = selectedCompareIds.includes(tool.id);

                    return (
                      <Surface
                        key={tool.id}
                        variant="bordered"
                        radius="lg"
                        padding="md"
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'space-between',
                          gap: '16px',
                          borderTop: '4px solid var(--aiims-primary)',
                        }}
                      >
                        <div>
                          {/* Header Row */}
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'flex-start',
                              justifyContent: 'space-between',
                              gap: '10px',
                              marginBottom: '8px',
                            }}
                          >
                            <div>
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '6px',
                                  marginBottom: '4px',
                                }}
                              >
                                <h4
                                  style={{
                                    margin: 0,
                                    fontSize: '16px',
                                    fontWeight: 800,
                                    color: 'var(--aiims-text-heading)',
                                  }}
                                >
                                  {tool.name}
                                </h4>
                                {getStatusBadge(tool.status)}
                              </div>
                              <span
                                style={{
                                  fontSize: '11px',
                                  color: 'var(--aiims-text-muted)',
                                  fontWeight: 600,
                                }}
                              >
                                by {tool.provider}
                              </span>
                            </div>

                            <Badge
                              variant={
                                resItem.matchLabel === 'Strong match'
                                  ? 'success'
                                  : resItem.matchLabel === 'Good match'
                                    ? 'purple'
                                    : 'neutral'
                              }
                              size="sm"
                            >
                              {resItem.matchLabel ||
                                `${resItem.matchScore || resItem.relevanceScore}% Match`}
                            </Badge>
                          </div>

                          {/* Why Matched Box */}
                          <div
                            style={{
                              backgroundColor: 'var(--aiims-card-banner-bg)',
                              border: '1px solid var(--aiims-card-banner-border)',
                              padding: '8px 12px',
                              borderRadius: '8px',
                              fontSize: '11.5px',
                              color: 'var(--aiims-primary)',
                              marginBottom: '10px',
                              fontWeight: 600,
                            }}
                          >
                            💡 <strong>Why it matches:</strong>
                            {resItem.whyMatches && resItem.whyMatches.length > 0 ? (
                              <ul style={{ margin: '4px 0 0 16px', padding: 0 }}>
                                {resItem.whyMatches.map((why: string, idx: number) => (
                                  <li key={idx}>{why}</li>
                                ))}
                              </ul>
                            ) : (
                              <span> {resItem.matchReason}</span>
                            )}
                          </div>

                          <p
                            style={{
                              margin: '0 0 12px',
                              fontSize: '12.5px',
                              color: 'var(--aiims-text-secondary)',
                              lineHeight: 1.45,
                            }}
                          >
                            {tool.shortDescription || tool.description}
                          </p>

                          {/* Pricing Pill & Verified Badge */}
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              flexWrap: 'wrap',
                              marginBottom: '12px',
                            }}
                          >
                            <Badge variant="purple" size="sm" icon={<Tag size={10} />}>
                              {tool.pricingDetails?.summary ||
                                tool.pricing ||
                                'Free tier available'}
                            </Badge>
                            <Badge variant="cyan" size="sm" icon={<ShieldCheck size={10} />}>
                              Verified
                            </Badge>
                          </div>
                        </div>

                        {/* Card Action Buttons */}
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            paddingTop: '10px',
                            borderTop: '1px solid var(--aiims-border-subtle)',
                            gap: '8px',
                          }}
                        >
                          <Button
                            variant="ghost"
                            size="sm"
                            icon={<Info size={12} />}
                            onClick={() => handleOpenDetailModal(tool, resItem.matchReason)}
                          >
                            Details
                          </Button>

                          <button
                            onClick={() => toggleSelectCompareId(tool.id)}
                            style={{
                              padding: '4px 10px',
                              borderRadius: '6px',
                              border: isSelectedForCompare
                                ? '1px solid var(--aiims-primary)'
                                : '1px solid var(--aiims-border-subtle)',
                              backgroundColor: isSelectedForCompare
                                ? 'var(--aiims-bg-card-subtle)'
                                : 'var(--aiims-bg-card)',
                              color: isSelectedForCompare
                                ? 'var(--aiims-primary)'
                                : 'var(--aiims-text-muted)',
                              fontSize: '11px',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            {isSelectedForCompare ? '✓ In Compare' : '+ Compare'}
                          </button>

                          <Button
                            variant={isAlreadyInWallet ? 'green' : 'primary'}
                            size="sm"
                            disabled={isAlreadyInWallet || addingToolId === tool.id}
                            icon={
                              isAlreadyInWallet ? (
                                <CheckCircle2 size={12} />
                              ) : addingToolId === tool.id ? (
                                <RefreshCw size={12} className="spin" />
                              ) : (
                                <Plus size={12} />
                              )
                            }
                            onClick={() => handleAddToolWithFeedback(tool)}
                          >
                            {isAlreadyInWallet
                              ? 'In Wallet'
                              : addingToolId === tool.id
                                ? 'Adding...'
                                : 'Add to Wallet'}
                          </Button>
                        </div>
                      </Surface>
                    );
                  })}
                </div>
              </Surface>
            ))}

          {/* DYNAMIC NEW & RECENTLY UPDATED TOOLS SECTION */}
          {newAndUpdatedTools.length > 0 && (
            <Surface variant="sky" radius="lg" padding="md">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: '12px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Zap size={18} color="var(--aiims-primary)" />
                  <h3
                    style={{
                      fontSize: '16px',
                      fontWeight: 800,
                      color: 'var(--aiims-text-heading)',
                      margin: 0,
                    }}
                  >
                    NEW & RECENTLY UPDATED AI TOOLS
                  </h3>
                </div>

                <Button
                  variant="outline"
                  size="sm"
                  icon={
                    isRefreshingDiscovery ? (
                      <RefreshCw size={12} className="spin" />
                    ) : (
                      <RefreshCw size={12} />
                    )
                  }
                  onClick={handleTriggerDiscovery}
                >
                  {isRefreshingDiscovery ? 'Syncing...' : 'Sync Ecosystem Discovery'}
                </Button>
              </div>

              <div className="aiims-card-grid" style={{ gap: '12px' }}>
                {newAndUpdatedTools.map((tool) => (
                  <div
                    key={tool.id}
                    style={{
                      padding: '12px',
                      backgroundColor: 'var(--aiims-bg-card)',
                      borderRadius: 'var(--aiims-card-radius, 12px)',
                      border: '1px solid var(--aiims-border-card)',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      boxShadow: 'var(--aiims-shadow-card)',
                    }}
                  >
                    <div>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          marginBottom: '6px',
                        }}
                      >
                        <span
                          style={{
                            fontSize: '14px',
                            fontWeight: 800,
                            color: 'var(--aiims-text-heading)',
                          }}
                        >
                          {tool.name}
                        </span>
                        {getStatusBadge(tool.status)}
                      </div>
                      <p
                        style={{
                          margin: '0 0 10px',
                          fontSize: '12px',
                          color: 'var(--aiims-text-body)',
                          lineHeight: 1.4,
                        }}
                      >
                        {tool.shortDescription || tool.description}
                      </p>
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        paddingTop: '8px',
                        borderTop: '1px solid var(--aiims-border-subtle)',
                      }}
                    >
                      <span
                        style={{ fontSize: '11px', color: 'var(--aiims-primary)', fontWeight: 700 }}
                      >
                        {tool.pricingDetails?.summary || tool.pricing || 'Free tier available'}
                      </span>
                      <Button variant="ghost" size="sm" onClick={() => handleOpenDetailModal(tool)}>
                        View Details →
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </Surface>
          )}

          {/* ASSESSMENT PROMPT SUGGESTIONS IN DISCOVER */}
          {assessmentInsights.hasAssessmentData && (
            <AssessmentPromptSuggestions
              insights={assessmentInsights}
              userTools={userTools}
              onAddTool={addToolToWallet}
              onAddAllTools={addMultipleToolsToWallet}
              onOpenToolDetail={(toolId) => {
                const found = catalog.find((t) => t.id === toolId);
                if (found)
                  handleOpenToolDetail(found, 'Suggested based on your assessment prompts');
              }}
            />
          )}

          {/* MARKET AI TOOLS CATALOG (13 CANONICAL DOMAINS & 4 MARKET TIERS) - Admin only */}
          {state.profile?.role === 'admin' && (
            <MarketCatalogView onNavigateToWallet={() => setActiveSection('wallet')} />
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 2: MY WALLET */}
      {/* ========================================================================= */}
      {activeSection === 'wallet' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* ASSESSMENT PROMPT SUGGESTIONS & AUTO-ADD PANEL */}
          {assessmentInsights.hasAssessmentData && (
            <AssessmentPromptSuggestions
              insights={assessmentInsights}
              userTools={userTools}
              onAddTool={addToolToWallet}
              onAddAllTools={addMultipleToolsToWallet}
              onOpenToolDetail={(toolId) => {
                const found = catalog.find((t) => t.id === toolId);
                if (found)
                  handleOpenToolDetail(found, 'Suggested based on your assessment prompts');
              }}
            />
          )}

          <Surface variant="gradient-hero" radius="lg" padding="md">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '16px',
              }}
            >
              <div>
                <h2
                  style={{
                    margin: '0 0 4px 0',
                    fontSize: '18px',
                    fontWeight: 800,
                    color: 'var(--aiims-text-heading)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <span>
                    {currentAudienceMode === 'entrepreneur'
                      ? '🚀 Your Startup Tech Stack'
                      : '🎒 Your Academic Toolkit'}
                  </span>
                </h2>
                <p
                  style={{
                    margin: '0 0 10px',
                    fontSize: '13px',
                    color: 'var(--aiims-text-secondary)',
                  }}
                >
                  {currentAudienceMode === 'entrepreneur'
                    ? 'Tools in your startup tech stack for customer discovery, validation, and operations. Track adoption and mastery.'
                    : 'Tools you currently use for academic studies, technical projects, and coursework. Track familiarity levels to grow your capability.'}
                </p>
                {/* Mastery Level Breakdown Chips */}
                <div
                  style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}
                >
                  <Badge variant="primary" size="sm">
                    Total: {userTools.length}
                  </Badge>
                  <Badge variant="success" size="sm">
                    Mastered: {userTools.filter((t) => t.familiarity === 'mastered').length}
                  </Badge>
                  <Badge variant="cyan" size="sm">
                    Proficient: {userTools.filter((t) => t.familiarity === 'proficient').length}
                  </Badge>
                  <Badge variant="warning" size="sm">
                    Practicing: {userTools.filter((t) => t.familiarity === 'practicing').length}
                  </Badge>
                  <Badge variant="purple" size="sm">
                    Exploring: {userTools.filter((t) => t.familiarity === 'exploring').length}
                  </Badge>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                {assessmentInsights.autoAddTools.some(
                  (t) => !userTools.some((u) => u.toolId === t.toolId)
                ) && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isSyncingPrompts}
                    icon={
                      isSyncingPrompts ? (
                        <RefreshCw size={14} className="spin" />
                      ) : (
                        <Sparkles size={14} color="var(--aiims-primary)" />
                      )
                    }
                    onClick={handleSyncPrompts}
                  >
                    {isSyncingPrompts ? 'Syncing...' : 'Sync Assessment Prompts'}
                  </Button>
                )}
                <Button
                  variant="primary"
                  size="sm"
                  icon={<Plus size={14} />}
                  onClick={() => setActiveSection('discover')}
                >
                  Discover & Add Tools
                </Button>
              </div>
            </div>
          </Surface>

          {/* User Tools List */}
          {userToolsWithDetails.length === 0 ? (
            <Surface variant="bordered" radius="lg" padding="lg" style={{ textAlign: 'center' }}>
              <Wallet
                style={{
                  width: '40px',
                  height: '40px',
                  color: 'var(--aiims-primary)',
                  margin: '0 auto 12px',
                }}
              />
              <h3
                style={{
                  margin: '0 0 6px',
                  fontSize: '16px',
                  fontWeight: 800,
                  color: 'var(--aiims-text-heading)',
                }}
              >
                {currentAudienceMode === 'entrepreneur'
                  ? 'Your Startup AI Stack is empty'
                  : 'Your Student AI Wallet is empty'}
              </h3>
              <p style={{ margin: '0 0 16px', fontSize: '13px', color: 'var(--aiims-text-muted)' }}>
                {currentAudienceMode === 'entrepreneur'
                  ? 'Use Requirement Search in Discover to find and add AI tools for market research, MVP prototyping, and customer validation.'
                  : 'Use Requirement Search in Discover to find and add AI tools relevant to your courses, research, or coding projects.'}
              </p>
              <Button variant="primary" size="sm" onClick={() => setActiveSection('discover')}>
                Explore Discover →
              </Button>
            </Surface>
          ) : (
            <div
              className="aiims-card-grid"
              style={{
                gridTemplateColumns:
                  'repeat(auto-fill, minmax(var(--aiims-card-min-width-desktop, 260px), 1fr))',
              }}
            >
              {userToolsWithDetails.map((tool) => (
                <Surface
                  key={tool.toolId}
                  variant="bordered"
                  radius="lg"
                  padding="md"
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '16px',
                  }}
                >
                  <div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        justifyContent: 'space-between',
                        gap: '12px',
                        marginBottom: '8px',
                      }}
                    >
                      <div>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                            marginBottom: '4px',
                            flexWrap: 'wrap',
                          }}
                        >
                          <h3
                            style={{
                              margin: 0,
                              fontSize: '16px',
                              fontWeight: 800,
                              color: 'var(--aiims-text-heading)',
                            }}
                          >
                            {tool.name}
                          </h3>
                          <MarketTierBadge
                            marketTier={tool.detail?.marketTier}
                            marketTierName={tool.detail?.marketTierName}
                            marketTierLabel={tool.detail?.marketTierLabel}
                            size="sm"
                          />
                          {(tool.userNotes?.toLowerCase().includes('assessment') ||
                            tool.customTags?.some((t) => t.includes('assessment'))) && (
                            <span
                              style={{
                                fontSize: '10px',
                                fontWeight: 800,
                                color: 'var(--aiims-primary)',
                                backgroundColor: 'var(--aiims-card-banner-bg)',
                                padding: '2px 8px',
                                borderRadius: '6px',
                                border: '1px solid var(--aiims-card-banner-border)',
                              }}
                            >
                              ✨ Assessment Prompt Match
                            </span>
                          )}
                        </div>
                        <Badge variant="neutral" size="sm">
                          {tool.primaryCategory}
                        </Badge>
                      </div>

                      <Badge variant={getFamiliarityBadgeVariant(tool.familiarity)} size="sm">
                        {getFamiliarityLabel(tool.familiarity)}
                      </Badge>
                    </div>

                    <p
                      style={{
                        margin: '0 0 12px 0',
                        fontSize: '13px',
                        color: 'var(--aiims-text-secondary)',
                        lineHeight: 1.5,
                      }}
                    >
                      {tool.description}
                    </p>

                    {/* Notes Section */}
                    {editingNotesToolId === tool.toolId ? (
                      <div
                        style={{
                          marginBottom: '12px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '6px',
                        }}
                      >
                        <textarea
                          value={notesInput}
                          onChange={(e) => setNotesInput(e.target.value)}
                          placeholder="Add personal notes..."
                          style={{
                            width: '100%',
                            padding: '8px',
                            borderRadius: '8px',
                            border: '1px solid var(--aiims-primary)',
                            backgroundColor: 'var(--aiims-input-bg)',
                            color: 'var(--aiims-input-text)',
                            fontSize: '12px',
                            outline: 'none',
                          }}
                        />
                        <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setEditingNotesToolId(null)}
                          >
                            Cancel
                          </Button>
                          <Button
                            variant="primary"
                            size="sm"
                            icon={<Save size={12} />}
                            onClick={() => handleSaveNotes(tool.toolId)}
                          >
                            Save Note
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'flex-start',
                          justifyContent: 'space-between',
                          backgroundColor: 'var(--aiims-bg-subtle)',
                          padding: '8px 12px',
                          borderRadius: '8px',
                          fontSize: '11px',
                          color: 'var(--aiims-text-secondary)',
                          marginBottom: '12px',
                          borderLeft: '3px solid var(--aiims-primary)',
                          gap: '8px',
                        }}
                      >
                        <span style={{ fontStyle: 'italic', flex: 1 }}>
                          {tool.userNotes ? `"${tool.userNotes}"` : 'No personal notes added yet.'}
                        </span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          {savedNotesId === tool.toolId && (
                            <span
                              style={{
                                fontSize: '11px',
                                color: 'var(--aiims-tint-emerald-text)',
                                fontWeight: 800,
                              }}
                            >
                              ✓ Saved
                            </span>
                          )}
                          <button
                            onClick={() => {
                              setEditingNotesToolId(tool.toolId);
                              setNotesInput(tool.userNotes || '');
                            }}
                            title="Edit notes"
                            aria-label={`Edit notes for ${tool.name}`}
                            style={{
                              border: 'none',
                              background: 'transparent',
                              color: 'var(--aiims-primary)',
                              cursor: 'pointer',
                              padding: '0',
                            }}
                          >
                            <Edit3 size={13} />
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Familiarity Selector */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        backgroundColor: 'var(--aiims-bg-subtle)',
                        padding: '6px 10px',
                        borderRadius: '10px',
                        border: '1px solid var(--aiims-border-subtle)',
                      }}
                    >
                      <span
                        style={{
                          fontSize: '11px',
                          fontWeight: 700,
                          color: 'var(--aiims-text-muted)',
                        }}
                      >
                        Familiarity:
                      </span>
                      <div style={{ display: 'flex', gap: '4px' }}>
                        {(
                          ['exploring', 'practicing', 'proficient', 'mastered'] as ToolFamiliarity[]
                        ).map((fam) => (
                          <button
                            key={fam}
                            onClick={() => updateToolFamiliarity(tool.toolId, fam)}
                            aria-label={`Set ${tool.name} familiarity to ${getFamiliarityLabel(fam)}`}
                            style={{
                              padding: '2px 8px',
                              borderRadius: '6px',
                              border:
                                tool.familiarity === fam
                                  ? '1px solid var(--aiims-primary)'
                                  : '1px solid transparent',
                              backgroundColor:
                                tool.familiarity === fam
                                  ? 'var(--aiims-card-banner-bg)'
                                  : 'transparent',
                              color:
                                tool.familiarity === fam
                                  ? 'var(--aiims-primary)'
                                  : 'var(--aiims-text-muted)',
                              fontSize: '10px',
                              fontWeight: tool.familiarity === fam ? 800 : 600,
                              cursor: 'pointer',
                            }}
                          >
                            {getFamiliarityLabel(fam)}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Actions Footer */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      paddingTop: '8px',
                      borderTop: '1px solid var(--aiims-border-subtle)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <Button
                        variant="ghost"
                        size="sm"
                        icon={<Info size={12} />}
                        onClick={() =>
                          tool.detail ? handleOpenDetailModal(tool.detail) : undefined
                        }
                      >
                        View Details & Track
                      </Button>
                      {tool.websiteUrl && tool.websiteUrl !== '#' && (
                        <a
                          href={tool.websiteUrl}
                          target="_blank"
                          rel="noreferrer"
                          style={{
                            textDecoration: 'none',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                            fontSize: '12px',
                            fontWeight: 700,
                            color: 'var(--aiims-primary)',
                          }}
                        >
                          Visit <ExternalLink size={12} />
                        </a>
                      )}
                    </div>

                    <Button
                      variant="ghost"
                      size="sm"
                      icon={<Trash2 size={12} />}
                      onClick={() => setConfirmRemoveTool({ id: tool.toolId, name: tool.name })}
                      style={{ color: 'var(--aiims-error, #ef4444)' }}
                    >
                      Remove
                    </Button>
                  </div>
                </Surface>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 3: COMPARE TOOLS — REQUIREMENT FIRST */}
      {/* ========================================================================= */}
      {activeSection === 'compare' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <ToolComparisonView
            allCatalogTools={catalog}
            selectedToolIds={selectedCompareIds}
            onRemoveTool={(id) =>
              setSelectedCompareIds((prev) => prev.filter((item) => item !== id))
            }
            onAddTool={(id) => {
              if (selectedCompareIds.length < 4 && !selectedCompareIds.includes(id)) {
                setSelectedCompareIds((prev) => [...prev, id]);
              }
            }}
            onClearAll={() => setSelectedCompareIds([])}
          />
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 3: CREDITS LEDGER, TRANSACTIONS & WALLET SERVICES */}
      {/* ========================================================================= */}
      {activeSection === 'transactions' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <WalletOperationCard
            balance={
              walletLedgerSummary.balance ??
              (typeof state.credits?.balance === 'number'
                ? state.credits.balance
                : state.profile?.aiimsCredits) ??
              0
            }
            onOperationComplete={() => {
              if (refreshCredits) refreshCredits().catch(() => {});
              if (refreshLearnerState) refreshLearnerState().catch(() => {});
              loadWalletSummary();
            }}
          />
          <CreditsLedgerSection onNavigateToMatching={() => setActiveSection('matching')} />
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 7B: PROMPT ANALYSIS & AI TOOL MATCHING */}
      {/* ========================================================================= */}
      {activeSection === 'analyze' && (
        <PromptToolAnalysisSection catalog={catalog} userToolIds={userTools.map((t) => t.toolId)} />
      )}

      {/* ========================================================================= */}
      {/* SECTION 8: PIPELINE ADMIN & OBSERVABILITY */}
      {/* ========================================================================= */}
      {activeSection === 'admin' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <Surface variant="gradient-hero" radius="lg" padding="md">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '12px',
              }}
            >
              <div>
                <h2
                  style={{
                    margin: '0 0 4px 0',
                    fontSize: '18px',
                    fontWeight: 800,
                    color: 'var(--aiims-text-heading)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <ShieldCheck size={20} style={{ color: 'var(--aiims-primary)' }} />
                  <span>AI Ecosystem Intelligence & Pipeline Observability</span>
                </h2>
                <p style={{ margin: 0, fontSize: '13px', color: 'var(--aiims-text-secondary)' }}>
                  Real-time pipeline dashboard monitoring discovery runs, evidence verification,
                  source registry health, and unverified candidate queues.
                </p>
              </div>

              <Button
                variant="primary"
                size="sm"
                icon={<RefreshCw size={14} />}
                onClick={handleFetchAdminData}
              >
                Refresh Pipeline Stats
              </Button>
            </div>
          </Surface>

          {/* Active Ingestion Lens Banner */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '12px',
              backgroundColor: 'var(--aiims-bg-card)',
              padding: '12px 16px',
              borderRadius: '12px',
              border: '1px solid var(--aiims-border-card)',
              boxShadow: 'var(--aiims-shadow-card)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  color: 'var(--aiims-primary)',
                  letterSpacing: '0.6px',
                  textTransform: 'uppercase',
                }}
              >
                ACTIVE INGESTION LENS:
              </span>
              <Badge
                variant={currentAudienceMode === 'entrepreneur' ? 'warning' : 'primary'}
                size="sm"
                icon={
                  currentAudienceMode === 'entrepreneur' ? (
                    <Rocket size={12} />
                  ) : (
                    <GraduationCap size={12} />
                  )
                }
              >
                {currentAudienceMode === 'entrepreneur'
                  ? 'Entrepreneur & Startup Tooling'
                  : 'Student & Academic Learning'}
              </Badge>
              <span style={{ fontSize: '12px', color: 'var(--aiims-text-muted)' }}>
                {currentAudienceMode === 'entrepreneur'
                  ? 'Candidate intake prioritizes API reliability, business pricing, prototyping, and venture analytics.'
                  : 'Candidate intake prioritizes free/student tiers, education verification, and research/learning workflows.'}
              </span>
            </div>
            <span style={{ fontSize: '11px', color: 'var(--aiims-text-subtle)', fontWeight: 600 }}>
              Telemetry synced with active audience mode
            </span>
          </div>

          {/* Pipeline Dashboard Metrics Row */}
          {adminDashboard && (
            <div
              className="aiims-card-grid"
              style={{
                gridTemplateColumns:
                  'repeat(auto-fit, minmax(var(--aiims-card-min-width-desktop, 260px), 1fr))',
              }}
            >
              <div
                style={{
                  padding: '16px',
                  backgroundColor: 'var(--aiims-bg-card)',
                  borderRadius: '12px',
                  border: '1px solid var(--aiims-border-card)',
                  boxShadow: 'var(--aiims-shadow-card)',
                }}
              >
                <div
                  style={{
                    fontSize: '11px',
                    fontWeight: 800,
                    color: 'var(--aiims-text-muted)',
                    textTransform: 'uppercase',
                    marginBottom: '4px',
                  }}
                >
                  Pipeline Status
                </div>
                <div
                  style={{
                    fontSize: '18px',
                    fontWeight: 800,
                    color: '#10b981',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <CheckCircle2 size={18} /> {adminDashboard.pipelineStatus || 'OPERATIONAL'}
                </div>
                <div
                  style={{ fontSize: '11px', color: 'var(--aiims-text-subtle)', marginTop: '4px' }}
                >
                  Mode: {adminDashboard.mode}
                </div>
              </div>

              <div
                style={{
                  padding: '16px',
                  backgroundColor: 'var(--aiims-bg-card)',
                  borderRadius: '12px',
                  border: '1px solid var(--aiims-border-card)',
                  boxShadow: 'var(--aiims-shadow-card)',
                }}
              >
                <div
                  style={{
                    fontSize: '11px',
                    fontWeight: 800,
                    color: 'var(--aiims-text-muted)',
                    textTransform: 'uppercase',
                    marginBottom: '4px',
                  }}
                >
                  Verified Active Tools
                </div>
                <div style={{ fontSize: '22px', fontWeight: 800, color: 'var(--aiims-primary)' }}>
                  {adminDashboard.activeVerifiedTools || catalog.length}
                </div>
                <div
                  style={{ fontSize: '11px', color: 'var(--aiims-text-subtle)', marginTop: '4px' }}
                >
                  out of {adminDashboard.totalToolsInCatalog || catalog.length} total tools
                </div>
              </div>

              <div
                style={{
                  padding: '16px',
                  backgroundColor: 'var(--aiims-bg-card)',
                  borderRadius: '12px',
                  border: '1px solid var(--aiims-border-card)',
                  boxShadow: 'var(--aiims-shadow-card)',
                }}
              >
                <div
                  style={{
                    fontSize: '11px',
                    fontWeight: 800,
                    color: 'var(--aiims-text-muted)',
                    textTransform: 'uppercase',
                    marginBottom: '4px',
                  }}
                >
                  Pending Candidates
                </div>
                <div
                  style={{
                    fontSize: '22px',
                    fontWeight: 800,
                    color: adminCandidates.length > 0 ? '#f59e0b' : '#10b981',
                  }}
                >
                  {adminCandidates.length}
                </div>
                <div
                  style={{ fontSize: '11px', color: 'var(--aiims-text-subtle)', marginTop: '4px' }}
                >
                  Awaiting evidence verification
                </div>
              </div>

              <div
                style={{
                  padding: '16px',
                  backgroundColor: 'var(--aiims-bg-card)',
                  borderRadius: '12px',
                  border: '1px solid var(--aiims-border-card)',
                  boxShadow: 'var(--aiims-shadow-card)',
                }}
              >
                <div
                  style={{
                    fontSize: '11px',
                    fontWeight: 800,
                    color: 'var(--aiims-text-muted)',
                    textTransform: 'uppercase',
                    marginBottom: '4px',
                  }}
                >
                  Evidence Corpus
                </div>
                <div style={{ fontSize: '22px', fontWeight: 800, color: '#0284c7' }}>
                  {adminDashboard.totalEvidenceDocs || 12}
                </div>
                <div
                  style={{ fontSize: '11px', color: 'var(--aiims-text-subtle)', marginTop: '4px' }}
                >
                  Verifiable claims stored
                </div>
              </div>
            </div>
          )}

          {/* Configured Source Registry */}
          <Surface variant="bordered" radius="lg" padding="md">
            <h3
              style={{
                fontSize: '16px',
                fontWeight: 800,
                color: 'var(--aiims-text-heading)',
                margin: '0 0 12px',
              }}
            >
              Configured Intelligence Tool Sources
            </h3>

            <div className="aiims-card-grid" style={{ gap: '12px' }}>
              {(adminSources.length > 0
                ? adminSources
                : [
                    {
                      id: 'src-official',
                      name: 'Official AI Product Releases & Pricing Pages',
                      type: 'WEB/JSON',
                      priority: 1,
                      enabled: true,
                    },
                    {
                      id: 'src-github',
                      name: 'GitHub Open Source AI Model Repositories',
                      type: 'API',
                      priority: 2,
                      enabled: true,
                    },
                    {
                      id: 'src-huggingface',
                      name: 'Hugging Face Trending AI Models',
                      type: 'API',
                      priority: 3,
                      enabled: true,
                    },
                    {
                      id: 'src-news',
                      name: 'AI Product Announcements & RSS Changelogs',
                      type: 'RSS',
                      priority: 4,
                      enabled: true,
                    },
                  ]
              ).map((src) => (
                <div
                  key={src.id}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 'var(--aiims-card-radius, 12px)',
                    border: '1px solid var(--aiims-border-subtle)',
                    backgroundColor: 'var(--aiims-bg-subtle)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <div>
                    <div
                      style={{
                        fontSize: '13px',
                        fontWeight: 800,
                        color: 'var(--aiims-text-heading)',
                      }}
                    >
                      {src.name}
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--aiims-text-muted)' }}>
                      Type: {src.type} • Trust Rank: #{src.priority}
                    </div>
                  </div>
                  <Badge variant={src.enabled ? 'success' : 'neutral'} size="sm">
                    {src.enabled ? 'Active Source' : 'Disabled'}
                  </Badge>
                </div>
              ))}
            </div>
          </Surface>

          {/* Pending Candidates Queue */}
          <Surface variant="bordered" radius="lg" padding="md">
            <h3
              style={{
                fontSize: '16px',
                fontWeight: 800,
                color: 'var(--aiims-text-heading)',
                margin: '0 0 12px',
              }}
            >
              Discovered Tool Candidates Queue
            </h3>

            {adminCandidates.length === 0 ? (
              <div
                style={{
                  padding: '20px',
                  textAlign: 'center',
                  color: 'var(--aiims-text-muted)',
                  fontSize: '13px',
                }}
              >
                ✓ All discovered tools are verified and integrated. No pending unverified candidates
                in queue.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {adminCandidates.map((cand) => (
                  <div
                    key={cand.id}
                    style={{
                      padding: '12px 16px',
                      borderRadius: '10px',
                      border: '1px solid var(--aiims-tint-amber-border)',
                      backgroundColor: 'var(--aiims-tint-amber-bg)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: '10px',
                    }}
                  >
                    <div>
                      <div
                        style={{
                          fontSize: '14px',
                          fontWeight: 800,
                          color: 'var(--aiims-text-heading)',
                        }}
                      >
                        {cand.name}{' '}
                        <span
                          style={{
                            fontSize: '11px',
                            color: 'var(--aiims-tint-amber-text)',
                            fontWeight: 600,
                          }}
                        >
                          by {cand.provider}
                        </span>
                      </div>
                      <div
                        style={{
                          fontSize: '12px',
                          color: 'var(--aiims-tint-amber-text)',
                          margin: '2px 0 0',
                        }}
                      >
                        Website: {cand.websiteUrl || cand.officialWebsite || 'N/A'} • Status:{' '}
                        {cand.verificationStatus}
                      </div>
                    </div>

                    <Button
                      variant="amber"
                      size="sm"
                      onClick={async () => {
                        await apiClient.verifyAdminCandidate(cand.id, { activate: true });
                        handleFetchAdminData();
                        const updatedCat = await apiClient.getWalletCatalog();
                        if (Array.isArray(updatedCat)) setCatalog(updatedCat);
                      }}
                    >
                      Verify & Activate Tool →
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </Surface>
        </div>
      )}

      {/* ========================================================================= */}
      {/* IN-APP TOOL DETAILS & 5-LEVEL LEARNING TRACK MODAL */}
      {/* ========================================================================= */}
      {selectedDetailTool && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.65)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: '20px',
          }}
        >
          <div
            style={{
              backgroundColor: 'var(--aiims-modal-bg)',
              borderRadius: '20px',
              border: '1px solid var(--aiims-modal-border)',
              maxWidth: '720px',
              width: '100%',
              maxHeight: '85vh',
              overflowY: 'auto',
              padding: '24px',
              position: 'relative',
              boxShadow: 'var(--aiims-shadow-modal)',
            }}
          >
            <button
              onClick={() => setSelectedDetailTool(null)}
              style={{
                position: 'absolute',
                top: '20px',
                right: '20px',
                border: 'none',
                background: 'transparent',
                cursor: 'pointer',
                color: 'var(--aiims-text-muted)',
              }}
            >
              <X size={20} />
            </button>

            {/* Modal Header */}
            <div style={{ marginBottom: '16px' }}>
              <div
                style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}
              >
                <Badge variant="purple" size="sm">
                  {selectedDetailTool.category}
                </Badge>
                <Badge variant="cyan" size="sm" icon={<ShieldCheck size={10} />}>
                  Verified Source
                </Badge>
                {getStatusBadge(selectedDetailTool.status)}
              </div>
              <h2
                style={{
                  fontSize: '24px',
                  fontWeight: 800,
                  color: 'var(--aiims-text-heading)',
                  margin: '0 0 4px',
                  fontFamily: "'Plus Jakarta Sans', sans-serif",
                }}
              >
                {selectedDetailTool.name}
              </h2>
              <div style={{ fontSize: '13px', color: 'var(--aiims-text-muted)' }}>
                by <strong>{selectedDetailTool.provider}</strong> • Verified at{' '}
                {new Date(selectedDetailTool.lastVerifiedAt).toLocaleDateString()}
              </div>
              {detailContextReason && (
                <div
                  style={{
                    fontSize: '12px',
                    color: 'var(--aiims-primary, #6366f1)',
                    marginTop: '4px',
                    fontStyle: 'italic',
                  }}
                >
                  Context: {detailContextReason}
                </div>
              )}
            </div>

            {/* Description */}
            <p
              style={{
                fontSize: '14px',
                color: 'var(--aiims-text-body)',
                lineHeight: 1.6,
                marginBottom: '20px',
              }}
            >
              {selectedDetailTool.description}
            </p>

            {/* Pricing Breakdown Box */}
            <div
              style={{
                backgroundColor: 'var(--aiims-bg-card-subtle)',
                border: '1px solid var(--aiims-border-card)',
                borderRadius: '12px',
                padding: '16px',
                marginBottom: '20px',
              }}
            >
              <div
                style={{
                  fontSize: '12px',
                  fontWeight: 800,
                  color: 'var(--aiims-primary)',
                  marginBottom: '8px',
                  textTransform: 'uppercase',
                }}
              >
                VERIFIED PRICING SUMMARY
              </div>
              <div
                style={{
                  fontSize: '15px',
                  fontWeight: 800,
                  color: 'var(--aiims-text-heading)',
                  marginBottom: '4px',
                }}
              >
                {selectedDetailTool.pricingDetails.summary}
              </div>
              {selectedDetailTool.pricingDetails.freeTierLimitations && (
                <div style={{ fontSize: '12px', color: 'var(--aiims-text-muted)' }}>
                  Note: {selectedDetailTool.pricingDetails.freeTierLimitations}
                </div>
              )}
            </div>

            {/* VERIFIED SOURCE EVIDENCE CLAIMS */}
            {detailEvidence.length > 0 && (
              <div
                style={{
                  backgroundColor: 'var(--aiims-tint-emerald-bg)',
                  border: '1px solid var(--aiims-tint-emerald-border)',
                  borderRadius: '12px',
                  padding: '14px',
                  marginBottom: '20px',
                }}
              >
                <div
                  style={{
                    fontSize: '12px',
                    fontWeight: 800,
                    color: 'var(--aiims-tint-emerald-text)',
                    marginBottom: '8px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <ShieldCheck size={14} color="#16a34a" />
                  VERIFIED SOURCE EVIDENCE
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {detailEvidence.map((ev, i) => (
                    <div
                      key={i}
                      style={{
                        fontSize: '12px',
                        color: 'var(--aiims-text-body)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <span>
                        <strong>• {ev.claim}:</strong> {ev.value}
                      </span>
                      {ev.sourceUrl && (
                        <a
                          href={ev.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{
                            fontSize: '11px',
                            color: 'var(--aiims-primary)',
                            fontWeight: 700,
                          }}
                        >
                          {ev.sourceTitle || 'View Source'}
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* WHAT CHANGED? (VERSION HISTORY) */}
            {detailHistory.length > 0 && (
              <div
                style={{
                  backgroundColor: 'var(--aiims-bg-card-subtle)',
                  border: '1px solid var(--aiims-border-subtle)',
                  borderRadius: '12px',
                  padding: '14px',
                  marginBottom: '20px',
                }}
              >
                <div
                  style={{
                    fontSize: '12px',
                    fontWeight: 800,
                    color: 'var(--aiims-text-heading)',
                    marginBottom: '8px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <Sparkles size={14} color="#6366f1" />
                  WHAT CHANGED? (VERSION & CHANGE LOG)
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {detailHistory.map((hist, i) => (
                    <div key={i} style={{ fontSize: '12px', color: 'var(--aiims-text-body)' }}>
                      <span style={{ fontWeight: 700, color: 'var(--aiims-primary)' }}>
                        [{hist.version}]
                      </span>{' '}
                      {hist.summary}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 5-LEVEL LEARNING TRACK */}
            {selectedDetailTool.learningTrack &&
              Array.isArray(selectedDetailTool.learningTrack) &&
              selectedDetailTool.learningTrack.length > 0 && (
                <div style={{ marginBottom: '20px' }}>
                  <div
                    style={{
                      fontSize: '14px',
                      fontWeight: 800,
                      color: 'var(--aiims-text-heading)',
                      marginBottom: '10px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <BookOpen size={16} color="#6366f1" />
                    BEGINNER → ADVANCED LEARNING TRACK
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {selectedDetailTool.learningTrack.map((lvl) => (
                      <div
                        key={lvl.level}
                        style={{
                          padding: '10px 14px',
                          borderRadius: '10px',
                          border: '1px solid var(--aiims-border-subtle)',
                          backgroundColor: 'var(--aiims-bg-card-subtle)',
                        }}
                      >
                        <div
                          style={{
                            fontSize: '12px',
                            fontWeight: 800,
                            color: 'var(--aiims-primary)',
                            marginBottom: '2px',
                          }}
                        >
                          {lvl.title}
                        </div>
                        <div
                          style={{
                            fontSize: '12px',
                            color: 'var(--aiims-text-body)',
                            marginBottom: '4px',
                          }}
                        >
                          {lvl.description}
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--aiims-text-muted)' }}>
                          <strong>Suggested Workflow:</strong> {lvl.suggestedWorkflow}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

            {/* Strengths & Limitations */}
            <div className="aiims-card-grid-2col" style={{ gap: '16px', marginBottom: '24px' }}>
              <div
                style={{
                  padding: '12px',
                  backgroundColor: 'var(--aiims-tint-emerald-bg)',
                  borderRadius: 'var(--aiims-card-radius, 12px)',
                  border: '1px solid var(--aiims-tint-emerald-border)',
                }}
              >
                <div
                  style={{
                    fontSize: '11px',
                    fontWeight: 800,
                    color: 'var(--aiims-tint-emerald-text)',
                    marginBottom: '6px',
                  }}
                >
                  STRENGTHS
                </div>
                <ul
                  style={{
                    margin: 0,
                    paddingLeft: '16px',
                    fontSize: '12px',
                    color: 'var(--aiims-tint-emerald-text)',
                    lineHeight: 1.5,
                  }}
                >
                  {(selectedDetailTool.strengths || []).map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              </div>

              <div
                style={{
                  padding: '12px',
                  backgroundColor: 'var(--aiims-tint-amber-bg)',
                  borderRadius: 'var(--aiims-card-radius, 12px)',
                  border: '1px solid var(--aiims-tint-amber-border)',
                }}
              >
                <div
                  style={{
                    fontSize: '11px',
                    fontWeight: 800,
                    color: 'var(--aiims-tint-amber-text)',
                    marginBottom: '6px',
                  }}
                >
                  LIMITATIONS
                </div>
                <ul
                  style={{
                    margin: 0,
                    paddingLeft: '16px',
                    fontSize: '12px',
                    color: 'var(--aiims-tint-amber-text)',
                    lineHeight: 1.5,
                  }}
                >
                  {(selectedDetailTool.limitations || []).map((l, i) => (
                    <li key={i}>{l}</li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Modal Footer Actions */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingTop: '16px',
                borderTop: '1px solid var(--aiims-border-subtle)',
              }}
            >
              {selectedDetailTool.officialWebsite || selectedDetailTool.websiteUrl ? (
                <a
                  href={selectedDetailTool.officialWebsite || selectedDetailTool.websiteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    textDecoration: 'none',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    fontSize: '13px',
                    fontWeight: 700,
                    color: 'var(--aiims-primary)',
                  }}
                >
                  Official Website <ExternalLink size={14} />
                </a>
              ) : (
                <span style={{ fontSize: '12px', color: 'var(--aiims-text-muted)' }}>
                  Website not available
                </span>
              )}

              <div style={{ display: 'flex', gap: '10px' }}>
                <Button variant="ghost" size="sm" onClick={() => setSelectedDetailTool(null)}>
                  Close
                </Button>
                {(() => {
                  const isDetailInWallet = userTools.some(
                    (t) => t.toolId === selectedDetailTool.id
                  );
                  return (
                    <Button
                      variant={isDetailInWallet ? 'green' : 'primary'}
                      size="md"
                      disabled={isDetailInWallet || addingToolId === selectedDetailTool.id}
                      icon={
                        isDetailInWallet ? (
                          <CheckCircle2 size={14} />
                        ) : addingToolId === selectedDetailTool.id ? (
                          <RefreshCw size={14} className="spin" />
                        ) : (
                          <Plus size={14} />
                        )
                      }
                      onClick={() => {
                        handleAddToolWithFeedback(selectedDetailTool);
                        setSelectedDetailTool(null);
                      }}
                    >
                      {isDetailInWallet
                        ? 'Already in Wallet'
                        : addingToolId === selectedDetailTool.id
                          ? 'Adding...'
                          : 'Add to My Wallet'}
                    </Button>
                  );
                })()}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* D6 Manual Usage Confirmation Modal */}
      {confirmationModalTool && (
        <UsageConfirmationModal
          tool={confirmationModalTool}
          isOpen={true}
          onClose={() => setConfirmationModalTool(null)}
          onSuccess={(conf: any) => {
            const toolId = conf?.toolId || confirmationModalTool.id;
            setConfirmedToolIds((prev) => (prev.includes(toolId) ? prev : [...prev, toolId]));
            setConfirmationModalTool(null);
          }}
        />
      )}
      {/* Phase D Wallet Removal Confirmation Modal */}
      <ConfirmRemoveModal
        tool={confirmRemoveTool}
        isOpen={Boolean(confirmRemoveTool)}
        onClose={() => setConfirmRemoveTool(null)}
        onConfirm={handleConfirmRemoveTool}
        isRemoving={isRemovingTool}
      />
    </div>
  );
};
