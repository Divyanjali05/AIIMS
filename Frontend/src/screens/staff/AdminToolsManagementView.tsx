import React, { useState, useEffect, useRef } from 'react';
import {
  Wrench,
  Search,
  Plus,
  RefreshCw,
  Edit2,
  Trash2,
  CheckCircle2,
  XCircle,
  ExternalLink,
  Tag,
  Layers,
  DollarSign,
  AlertCircle,
  X,
  ChevronLeft,
  ChevronRight,
  Sparkles,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { sanitizeExternalNavigationUrl } from '../../utils/urlSecurity';
import { ModalOverlay } from '../../components/common/ModalOverlay';
import { InlineAlert } from '../../components/common/InlineAlert';
import { formatDate, formatDateTime } from '../../utils/formatDate';
import { useAdminRoute } from '../../utils/adminRoutes';

type ToolsSubTab = 'catalog' | 'inferred' | 'domains';

const PENDING_STATUS = 'PENDING_VERIFICATION';

const verificationLabel = (status?: string): string =>
  (status || 'VERIFIED')
    .toLowerCase()
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');

export interface ToolItem {
  id: string;
  name: string;
  provider: string;
  description: string;
  shortDescription?: string;
  category: string;
  officialWebsite: string;
  pricing?: string;
  verificationStatus: string;
  activeStatus: boolean;
  capabilities: string[];
  domains: string[];
  subdomains: string[];
}

export const AdminToolsManagementView: React.FC = () => {
  const [tools, setTools] = useState<ToolItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);

  // Pagination, Filtering & Sorting (Zero 20-tool limit)
  const [page, setPage] = useState<number>(1);
  const tableTopRef = useRef<HTMLDivElement>(null);
  const goToPage = (next: number) => {
    setPage(next);
    tableTopRef.current?.scrollIntoView({ block: 'start' });
  };
  const [limit, setLimit] = useState<number | string>(25);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [catalogCounts, setCatalogCounts] = useState<{
    total: number;
    active: number;
    inactive: number;
    pendingVerification?: number;
  }>({ total: 0, active: 0, inactive: 0 });
  const [availableCategories, setAvailableCategories] = useState<string[]>([]);
  const [categoryOptions, setCategoryOptions] = useState<string[]>([]);
  const [availableProviders, setAvailableProviders] = useState<string[]>([]);
  const [search, setSearch] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [providerFilter, setProviderFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<string>('name');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  // Auto-Discovery & Integration Diagnostics
  const [syncingDiscovery, setSyncingDiscovery] = useState<boolean>(false);
  const [integrations, setIntegrations] = useState<
    Array<{ id: string; name: string; type: string; status: string; reason: string }>
  >([]);
  const [latestDiscoveryRun, setLatestDiscoveryRun] = useState<any | null>(null);

  // Sub-tabs: 'catalog' | 'inferred' | 'domains' (Phase 7)
  const { subTab: routeSubTab, navigate } = useAdminRoute();
  const subTab = (routeSubTab || 'catalog') as ToolsSubTab;
  const setSubTab = (tab: ToolsSubTab) => navigate('tools', tab);

  // Inferred Tools State (Phase 7)
  const [inferredTools, setInferredTools] = useState<any[]>([]);
  const [inferredLoading, setInferredLoading] = useState<boolean>(false);
  const [inferredStatusFilter, setInferredStatusFilter] = useState<string>('ALL');
  const [inferredSearch, setInferredSearch] = useState<string>('');
  const [reviewingItem, setReviewingItem] = useState<any | null>(null);
  const [reviewDecision, setReviewDecision] = useState<'APPROVE' | 'REJECT'>('APPROVE');
  const [reviewNotes, setReviewNotes] = useState<string>('');
  const [reviewSubmitting, setReviewSubmitting] = useState<boolean>(false);

  // 33 Domains Overview State (Phase 7)
  const [domainsData, setDomainsData] = useState<{
    totalDomains: number;
    coveredDomains: number;
    gapDomains: number;
    totalVerifiedTools: number;
    coveragePct: string;
    domains: any[];
  } | null>(null);
  const [domainsLoading, setDomainsLoading] = useState<boolean>(false);

  // Add / Edit Modal State
  const [showModal, setShowModal] = useState<boolean>(false);
  const [editingTool, setEditingTool] = useState<ToolItem | null>(null);
  const [formName, setFormName] = useState<string>('');
  const [formProvider, setFormProvider] = useState<string>('');
  const [formCategory, setFormCategory] = useState<string>('Reasoning & Writing');
  const [formDescription, setFormDescription] = useState<string>('');
  const [formWebsite, setFormWebsite] = useState<string>('');
  const [formPricing, setFormPricing] = useState<string>('Freemium');
  const [formCapabilities, setFormCapabilities] = useState<string>('');
  const [formDomains, setFormDomains] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const submitLockRef = useRef(false);

  const fetchDiscoveryStatus = async () => {
    try {
      const res = await apiClient.adminGetToolsDiscoveryStatus();
      if (res && res.success) {
        if (Array.isArray(res.integrations)) setIntegrations(res.integrations);
        setLatestDiscoveryRun(res.latestRun || null);
        if (res.counts) {
          setCatalogCounts((prev) => ({
            ...prev,
            total: res.counts.total ?? 0,
            active: res.counts.active ?? 0,
            inactive: res.counts.inactive ?? 0,
          }));
        }
      }
    } catch {
      // Integration diagnostics errors surfaced cleanly via catalog errorBanner if needed
    }
  };

  const fetchTools = async () => {
    setLoading(true);
    setErrorBanner(null);
    try {
      const res = await apiClient.adminListTools({
        page,
        limit,
        search,
        category: categoryFilter !== 'ALL' ? categoryFilter : undefined,
        provider: providerFilter !== 'ALL' ? providerFilter : undefined,
        status:
          statusFilter === 'active'
            ? 'active'
            : statusFilter === 'inactive'
              ? 'inactive'
              : undefined,
        sortBy,
        sortOrder,
      });

      if (res && res.success) {
        setTools(res.tools || []);
        if (res.counts) setCatalogCounts(res.counts);
        if (res.facets?.categories) setAvailableCategories(res.facets.categories);
        if (res.facets?.categoryOptions) setCategoryOptions(res.facets.categoryOptions);
        if (res.facets?.providers) setAvailableProviders(res.facets.providers);
        if (res.pagination) {
          setTotalPages(res.pagination.totalPages);
          setTotalCount(res.pagination.total);
        }
      } else {
        setErrorBanner(res?.error || 'Failed to fetch AI tools.');
      }
    } catch (err: any) {
      setErrorBanner(err?.message || 'Error communicating with catalog server.');
    } finally {
      setLoading(false);
    }
  };

  const handleDiscoverTools = async () => {
    setSyncingDiscovery(true);
    setErrorBanner(null);
    setSuccessBanner(null);
    try {
      const res = await apiClient.adminDiscoverTools();
      if (res && res.success) {
        setSuccessBanner(
          res.message || `Tool discovery completed. ${res.counts?.total || 0} tools in catalog.`
        );
        if (Array.isArray(res.integrations)) setIntegrations(res.integrations);
        if (res.counts) setCatalogCounts((prev) => ({ ...prev, ...res.counts }));
        setPage(1);
        await Promise.all([fetchTools(), fetchDiscoveryStatus()]);
      } else {
        setErrorBanner(res?.error || 'Automatic tool discovery failed.');
      }
    } catch (err: any) {
      // A client timeout does not stop the server-side sync; show its latest state instead
      const timedOut =
        err?.name === 'AbortError' || /abort|timed? ?out/i.test(String(err?.message || ''));
      if (timedOut) {
        setSuccessBanner(
          'Discovery is still running on the server. The catalog below was refreshed; check again in a minute for the final counts.'
        );
        await Promise.all([fetchTools(), fetchDiscoveryStatus()]);
      } else {
        setErrorBanner(err?.message || 'Automatic tool discovery failed.');
      }
    } finally {
      setSyncingDiscovery(false);
    }
  };

  useEffect(() => {
    fetchDiscoveryStatus();
  }, []);

  useEffect(() => {
    fetchTools();
  }, [page, limit, categoryFilter, providerFilter, statusFilter, sortBy, sortOrder]);

  const fetchInferredTools = async () => {
    setInferredLoading(true);
    try {
      const res = await apiClient.adminListInferredTools({
        status: inferredStatusFilter !== 'ALL' ? inferredStatusFilter : undefined,
        search: inferredSearch || undefined,
      });
      if (res && res.success) {
        setInferredTools(res.tools || []);
      }
    } catch (err: any) {
      setErrorBanner(err?.message || 'Failed to load inferred tools.');
    } finally {
      setInferredLoading(false);
    }
  };

  const fetchDomainRules = async () => {
    setDomainsLoading(true);
    try {
      const res = await apiClient.adminGetDomainRules();
      if (res && res.success) {
        setDomainsData(res);
      }
    } catch (err: any) {
      setErrorBanner(err?.message || 'Failed to load domain rules.');
    } finally {
      setDomainsLoading(false);
    }
  };

  useEffect(() => {
    if (subTab === 'inferred') {
      fetchInferredTools();
    } else if (subTab === 'domains') {
      fetchDomainRules();
    }
  }, [subTab, inferredStatusFilter]);

  const handleReviewInferredToolSubmit = async () => {
    if (!reviewingItem || submitLockRef.current) return;
    submitLockRef.current = true;
    setReviewSubmitting(true);
    setReviewError(null);
    try {
      const res = await apiClient.adminReviewInferredTool({
        learnerId: reviewingItem.learnerId,
        toolName: reviewingItem.toolName,
        decision: reviewDecision,
        notes: reviewNotes,
      });
      if (res && res.success) {
        setSuccessBanner(res.message || 'Inferred tool reviewed successfully.');
        setReviewingItem(null);
        setReviewNotes('');
        fetchInferredTools();
      } else {
        setReviewError(res?.error || 'Failed to review inferred tool.');
      }
    } catch (err: any) {
      setReviewError(err?.message || 'Error reviewing inferred tool.');
    } finally {
      submitLockRef.current = false;
      setReviewSubmitting(false);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    fetchTools();
  };

  const closeReview = () => {
    setReviewingItem(null);
    setReviewError(null);
  };

  const handleOpenAddModal = () => {
    setFormError(null);
    setEditingTool(null);
    setFormName('');
    setFormProvider('');
    setFormCategory('Reasoning & Writing');
    setFormDescription('');
    setFormWebsite('');
    setFormPricing('Freemium');
    setFormCapabilities('');
    setFormDomains('');
    setShowModal(true);
  };

  const handleOpenEditModal = (tool: ToolItem) => {
    setFormError(null);
    setEditingTool(tool);
    setFormName(tool.name);
    setFormProvider(tool.provider);
    setFormCategory(tool.category);
    setFormDescription(tool.description || '');
    setFormWebsite(tool.officialWebsite || '');
    setFormPricing(tool.pricing || 'Freemium');
    setFormCapabilities(tool.capabilities ? tool.capabilities.join(', ') : '');
    setFormDomains(tool.domains ? tool.domains.join(', ') : '');
    setShowModal(true);
  };

  const handleSaveTool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current) return;
    if (!formName.trim() || !formProvider.trim()) {
      setFormError('Tool name and provider are required.');
      return;
    }

    submitLockRef.current = true;
    setSubmitting(true);
    setFormError(null);
    setErrorBanner(null);
    setSuccessBanner(null);

    const capabilitiesArray = formCapabilities
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean);

    const domainsArray = formDomains
      .split(',')
      .map((d) => d.trim())
      .filter(Boolean);

    try {
      if (editingTool) {
        const res = await apiClient.adminUpdateTool(editingTool.id, {
          name: formName,
          provider: formProvider,
          category: formCategory,
          description: formDescription,
          officialWebsite: formWebsite,
          pricing: formPricing,
          capabilities: capabilitiesArray,
          domains: domainsArray.length > 0 ? domainsArray : [formCategory],
        });

        if (res && res.success) {
          setSuccessBanner(`Updated '${formName}' successfully.`);
          setShowModal(false);
          fetchTools();
        } else {
          setFormError(res?.error || 'Failed to update tool.');
        }
      } else {
        const res = await apiClient.adminCreateTool({
          name: formName,
          provider: formProvider,
          category: formCategory,
          description: formDescription,
          officialWebsite: formWebsite,
          pricing: formPricing,
          capabilities: capabilitiesArray,
          domains: domainsArray.length > 0 ? domainsArray : [formCategory],
        });

        if (res && res.success) {
          setSuccessBanner(
            `Registered '${formName.trim()}' as Pending Verification. Learners will see it once you verify it.`
          );
          setShowModal(false);
          fetchTools();
        } else {
          setFormError(res?.error || 'Failed to create tool.');
        }
      }
    } catch (err: any) {
      setFormError(err?.message || 'Error saving tool.');
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  const handleVerifyTool = async (tool: ToolItem) => {
    if (verifyingId) return;
    if (
      !window.confirm(
        `Verify "${tool.name}" (${tool.officialWebsite || 'no website given'})? It will become active and visible to learners.`
      )
    ) {
      return;
    }
    setVerifyingId(tool.id);
    setErrorBanner(null);
    setSuccessBanner(null);
    try {
      const res = await apiClient.adminUpdateTool(tool.id, {
        verificationStatus: 'VERIFIED',
        activeStatus: true,
      });
      if (res && res.success) {
        setSuccessBanner(`Tool '${tool.name}' verified and activated.`);
        fetchTools();
      } else {
        setErrorBanner(res?.error || 'Failed to verify tool.');
      }
    } catch (err: any) {
      setErrorBanner(err?.message || 'Error verifying tool.');
    } finally {
      setVerifyingId(null);
    }
  };

  const handleToggleStatus = async (tool: ToolItem) => {
    setErrorBanner(null);
    setSuccessBanner(null);
    try {
      const newStatus = !tool.activeStatus;
      const res = await apiClient.adminToggleToolStatus(tool.id, newStatus);
      if (res && res.success) {
        setSuccessBanner(`Tool '${tool.name}' ${newStatus ? 'activated' : 'deactivated'}.`);
        fetchTools();
      } else {
        setErrorBanner(res?.error || 'Failed to update tool status.');
      }
    } catch (err: any) {
      setErrorBanner(err?.message || 'Error updating tool status.');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div>
          <h2
            style={{
              fontSize: 22,
              fontWeight: 700,
              color: 'var(--text-primary, #0f172a)',
              margin: 0,
            }}
          >
            AI Tools Catalog Administration
          </h2>
          <p style={{ color: 'var(--text-secondary, #64748b)', fontSize: 13, margin: '4px 0 0' }}>
            Automatic catalog discovery &amp; management across {catalogCounts.total || totalCount}{' '}
            Tools ({catalogCounts.active} active • {catalogCounts.inactive} disabled
            {catalogCounts.pendingVerification
              ? ` • ${catalogCounts.pendingVerification} pending verification`
              : ''}
            ).
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button
            onClick={handleDiscoverTools}
            disabled={syncingDiscovery}
            variant="secondary"
            size="sm"
          >
            <Sparkles size={14} style={{ marginRight: 6 }} />
            {syncingDiscovery ? 'Discovering...' : 'Auto-Discover & Sync Tools'}
          </Button>
          <Button onClick={fetchTools} variant="secondary" size="sm">
            <RefreshCw
              size={14}
              style={{ marginRight: 6 }}
              className={loading ? 'animate-spin' : ''}
            />
            Refresh
          </Button>
          <Button onClick={handleOpenAddModal} variant="primary" size="sm">
            <Plus size={14} style={{ marginRight: 6 }} />
            Add Tool
          </Button>
        </div>
      </div>

      {/* Real Integration & Provider Discovery Status Strip */}
      {integrations.length > 0 && (
        <Surface style={{ padding: 14 }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 8,
              marginBottom: 8,
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary, #0f172a)' }}>
              Connected Tool Sources &amp; AI Integrations
            </div>
            {latestDiscoveryRun && (
              <div style={{ fontSize: 11, color: 'var(--text-secondary, #64748b)' }}>
                Last Sync: {formatDateTime(latestDiscoveryRun.startedAt)} (
                {latestDiscoveryRun.status})
              </div>
            )}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {integrations.map((integ) => (
              <div
                key={integ.id}
                title={integ.reason}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '5px 10px',
                  borderRadius: 6,
                  fontSize: 11,
                  fontWeight: 600,
                  border:
                    integ.status === 'CONFIGURED'
                      ? '1px solid var(--aiims-card-mint-border, #bbf7d0)'
                      : '1px solid var(--border-color, #e2e8f0)',
                  background:
                    integ.status === 'CONFIGURED'
                      ? 'var(--aiims-card-mint-bg, #f0fdf4)'
                      : 'var(--bg-secondary, #f8fafc)',
                  color:
                    integ.status === 'CONFIGURED'
                      ? 'var(--aiims-card-mint-text, #166534)'
                      : 'var(--text-secondary, #64748b)',
                }}
              >
                <span>{integ.name}:</span>
                <span>{integ.status === 'CONFIGURED' ? 'Configured' : 'Not set up'}</span>
              </div>
            ))}
          </div>
          {integrations.some((integ) => integ.status !== 'CONFIGURED') && (
            <div style={{ marginTop: 10, fontSize: 12, color: 'var(--text-secondary, #64748b)' }}>
              These optional sources are switched off until they are set up on the server. The
              catalog keeps working without them.
              <ul style={{ margin: '6px 0 0', paddingLeft: 18, lineHeight: 1.6 }}>
                {integrations
                  .filter((integ) => integ.status !== 'CONFIGURED')
                  .map((integ) => (
                    <li key={integ.id} style={{ overflowWrap: 'anywhere' }}>
                      <strong>{integ.name}:</strong> {integ.reason}
                    </li>
                  ))}
              </ul>
            </div>
          )}
        </Surface>
      )}

      {/* Feedback Banners */}
      {errorBanner && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 16px',
            borderRadius: 8,
            background: 'var(--aiims-card-rose-bg, #fee2e2)',
            border: '1px solid var(--aiims-card-rose-border, #fecaca)',
            color: 'var(--aiims-card-rose-text, #991b1b)',
            fontSize: 13,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertCircle size={16} />
            <span>{errorBanner}</span>
          </div>
          <button
            aria-label="Close"
            onClick={() => setErrorBanner(null)}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--aiims-card-rose-text, #991b1b)',
            }}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {successBanner && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 16px',
            borderRadius: 8,
            background: 'var(--aiims-card-mint-bg, #dcfce7)',
            border: '1px solid var(--aiims-card-mint-border, #bbf7d0)',
            color: 'var(--aiims-card-mint-text, #166534)',
            fontSize: 13,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <CheckCircle2 size={16} />
            <span>{successBanner}</span>
          </div>
          <button
            aria-label="Close"
            onClick={() => setSuccessBanner(null)}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--aiims-card-mint-text, #166534)',
            }}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Sub-Tabs: Tool Catalog | Inferred Tools Review | 33 Domains & Rules */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 8,
          borderBottom: '1px solid var(--border-color, #e2e8f0)',
          paddingBottom: 8,
        }}
      >
        <button
          onClick={() => setSubTab('catalog')}
          style={{
            padding: '8px 16px',
            borderRadius: 6,
            border: 'none',
            background: subTab === 'catalog' ? 'var(--aiims-purple, #6366f1)' : 'transparent',
            color: subTab === 'catalog' ? '#fff' : 'var(--text-secondary, #64748b)',
            fontWeight: subTab === 'catalog' ? 700 : 500,
            fontSize: 13,
            cursor: 'pointer',
          }}
        >
          Tool Catalog ({catalogCounts.total || totalCount || tools.length})
        </button>
        <button
          onClick={() => setSubTab('inferred')}
          style={{
            padding: '8px 16px',
            borderRadius: 6,
            border: 'none',
            background: subTab === 'inferred' ? 'var(--aiims-purple, #6366f1)' : 'transparent',
            color: subTab === 'inferred' ? '#fff' : 'var(--text-secondary, #64748b)',
            fontWeight: subTab === 'inferred' ? 700 : 500,
            fontSize: 13,
            cursor: 'pointer',
          }}
        >
          Inferred AI Tools Review {inferredTools.length > 0 && `(${inferredTools.length})`}
        </button>
        <button
          onClick={() => setSubTab('domains')}
          style={{
            padding: '8px 16px',
            borderRadius: 6,
            border: 'none',
            background: subTab === 'domains' ? 'var(--aiims-purple, #6366f1)' : 'transparent',
            color: subTab === 'domains' ? '#fff' : 'var(--text-secondary, #64748b)',
            fontWeight: subTab === 'domains' ? 700 : 500,
            fontSize: 13,
            cursor: 'pointer',
          }}
        >
          33 Canonical Domains & Recommendation Rules
        </button>
      </div>

      {subTab === 'catalog' && (
        <>
          {/* Filter Bar */}
          <Surface style={{ padding: 16 }}>
            <form
              onSubmit={handleSearchSubmit}
              style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}
            >
              <div style={{ flex: '1 1 240px', position: 'relative' }}>
                <Search
                  size={16}
                  style={{
                    position: 'absolute',
                    left: 12,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--text-secondary, #64748b)',
                  }}
                />
                <input
                  aria-label="Search by tool name, provider, or capability..."
                  type="text"
                  placeholder="Search by tool name, provider, or capability..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '9px 12px 9px 36px',
                    borderRadius: 8,
                    border: '1px solid var(--border-color, #e2e8f0)',
                    background: 'var(--surface-primary, #ffffff)',
                    color: 'var(--text-primary, #0f172a)',
                    fontSize: 13,
                    outline: 'none',
                  }}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span
                  style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-secondary, #64748b)' }}
                >
                  Category:
                </span>
                <select
                  aria-label="Category"
                  value={categoryFilter}
                  onChange={(e) => {
                    setCategoryFilter(e.target.value);
                    setPage(1);
                  }}
                  style={{
                    padding: '8px 12px',
                    borderRadius: 8,
                    border: '1px solid var(--border-color, #e2e8f0)',
                    background: 'var(--surface-primary, #ffffff)',
                    color: 'var(--text-primary, #0f172a)',
                    fontSize: 13,
                  }}
                >
                  <option value="ALL">All Categories ({availableCategories.length})</option>
                  {availableCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span
                  style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-secondary, #64748b)' }}
                >
                  Provider:
                </span>
                <select
                  aria-label="Provider"
                  value={providerFilter}
                  onChange={(e) => {
                    setProviderFilter(e.target.value);
                    setPage(1);
                  }}
                  style={{
                    padding: '8px 12px',
                    borderRadius: 8,
                    border: '1px solid var(--border-color, #e2e8f0)',
                    background: 'var(--surface-primary, #ffffff)',
                    color: 'var(--text-primary, #0f172a)',
                    fontSize: 13,
                    maxWidth: 180,
                  }}
                >
                  <option value="ALL">All Providers ({availableProviders.length})</option>
                  {availableProviders.map((prov) => (
                    <option key={prov} value={prov}>
                      {prov}
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span
                  style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-secondary, #64748b)' }}
                >
                  Sort:
                </span>
                <select
                  aria-label="Sort"
                  value={`${sortBy}:${sortOrder}`}
                  onChange={(e) => {
                    const [col, ord] = e.target.value.split(':');
                    setSortBy(col);
                    setSortOrder(ord === 'desc' ? 'desc' : 'asc');
                    setPage(1);
                  }}
                  style={{
                    padding: '8px 12px',
                    borderRadius: 8,
                    border: '1px solid var(--border-color, #e2e8f0)',
                    background: 'var(--surface-primary, #ffffff)',
                    color: 'var(--text-primary, #0f172a)',
                    fontSize: 13,
                  }}
                >
                  <option value="name:asc">Name (A-Z)</option>
                  <option value="name:desc">Name (Z-A)</option>
                  <option value="provider:asc">Provider (A-Z)</option>
                  <option value="category:asc">Category (A-Z)</option>
                  <option value="activeStatus:desc">Active First</option>
                  <option value="lastUpdatedAt:desc">Recently Updated</option>
                </select>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span
                  style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-secondary, #64748b)' }}
                >
                  Show:
                </span>
                <select
                  aria-label="Show"
                  value={String(limit)}
                  onChange={(e) => {
                    const val = e.target.value;
                    setLimit(val === 'all' ? 'all' : Number(val));
                    setPage(1);
                  }}
                  style={{
                    padding: '8px 12px',
                    borderRadius: 8,
                    border: '1px solid var(--border-color, #e2e8f0)',
                    background: 'var(--surface-primary, #ffffff)',
                    color: 'var(--text-primary, #0f172a)',
                    fontSize: 13,
                  }}
                >
                  <option value="25">25 per page</option>
                  <option value="50">50 per page</option>
                  <option value="100">100 per page</option>
                  <option value="all">All ({totalCount || catalogCounts.total || 'All'})</option>
                </select>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span
                  style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-secondary, #64748b)' }}
                >
                  Status:
                </span>
                <select
                  aria-label="Status"
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setPage(1);
                  }}
                  style={{
                    padding: '8px 12px',
                    borderRadius: 8,
                    border: '1px solid var(--border-color, #e2e8f0)',
                    background: 'var(--surface-primary, #ffffff)',
                    color: 'var(--text-primary, #0f172a)',
                    fontSize: 13,
                  }}
                >
                  <option value="ALL">All Status</option>
                  <option value="active">Active Only</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>

              <Button type="submit" variant="primary" size="sm">
                Search
              </Button>
            </form>
          </Surface>

          {/* Tools Table */}
          <div ref={tableTopRef} style={{ scrollMarginTop: 80 }} />
          <Surface style={{ overflow: 'hidden', padding: 0 }}>
            <div style={{ overflowX: 'auto' }}>
              <table
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  textAlign: 'left',
                  fontSize: 13,
                }}
              >
                <thead>
                  <tr
                    style={{
                      background: 'rgba(0,0,0,0.02)',
                      borderBottom: '1px solid var(--border-color, #e2e8f0)',
                      color: 'var(--text-secondary, #64748b)',
                      fontWeight: 600,
                    }}
                  >
                    <th style={{ padding: '12px 16px' }}>Tool & Provider</th>
                    <th style={{ padding: '12px 16px' }}>Category & Domains</th>
                    <th style={{ padding: '12px 16px' }}>Pricing Tier</th>
                    <th style={{ padding: '12px 16px' }}>Capabilities</th>
                    <th style={{ padding: '12px 16px' }}>Verification</th>
                    <th style={{ padding: '12px 16px' }}>Status</th>
                    <th style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {loading && tools.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        style={{
                          padding: 40,
                          textAlign: 'center',
                          color: 'var(--text-secondary, #64748b)',
                        }}
                      >
                        <RefreshCw
                          size={24}
                          className="animate-spin"
                          style={{ margin: '0 auto 8px', color: 'var(--aiims-purple, #6366f1)' }}
                        />
                        Loading tools catalog...
                      </td>
                    </tr>
                  ) : tools.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        style={{
                          padding: 40,
                          textAlign: 'center',
                          color: 'var(--text-secondary, #64748b)',
                        }}
                      >
                        <div style={{ fontWeight: 600, marginBottom: 8 }}>
                          No AI tools matched your search or filters.
                        </div>
                        <Button
                          onClick={handleDiscoverTools}
                          disabled={syncingDiscovery}
                          variant="secondary"
                          size="sm"
                        >
                          <Sparkles size={13} style={{ marginRight: 5 }} />
                          Run Auto-Discovery Sync
                        </Button>
                      </td>
                    </tr>
                  ) : (
                    tools.map((tool) => (
                      <tr
                        key={tool.id}
                        style={{
                          borderBottom: '1px solid var(--border-color, #e2e8f0)',
                          transition: 'background-color 0.15s ease',
                        }}
                      >
                        {/* Tool Name & Provider */}
                        <td style={{ padding: '14px 16px' }}>
                          <div
                            style={{
                              fontWeight: 600,
                              color: 'var(--text-primary, #0f172a)',
                              display: 'flex',
                              alignItems: 'center',
                              gap: 6,
                            }}
                          >
                            <span>{tool.name}</span>
                            {sanitizeExternalNavigationUrl(tool.officialWebsite) && (
                              <a
                                href={sanitizeExternalNavigationUrl(tool.officialWebsite)!}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{ color: 'var(--aiims-purple, #6366f1)' }}
                                title="Visit Official Website"
                              >
                                <ExternalLink size={12} />
                              </a>
                            )}
                          </div>
                          <div
                            style={{
                              fontSize: 12,
                              color: 'var(--text-secondary, #64748b)',
                              marginTop: 2,
                            }}
                          >
                            {tool.provider} • ID: {tool.id}
                          </div>
                        </td>

                        {/* Category & Domains */}
                        <td style={{ padding: '14px 16px' }}>
                          <div style={{ fontWeight: 500 }}>{tool.category}</div>
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 4 }}>
                            {(tool.domains || []).slice(0, 2).map((d, i) => (
                              <span
                                key={i}
                                style={{
                                  fontSize: 10,
                                  padding: '2px 6px',
                                  borderRadius: 4,
                                  background: 'rgba(99, 102, 241, 0.08)',
                                  color: 'var(--aiims-purple, #6366f1)',
                                  fontWeight: 500,
                                }}
                              >
                                {d}
                              </span>
                            ))}
                          </div>
                        </td>

                        {/* Pricing */}
                        <td style={{ padding: '14px 16px' }}>
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 600,
                              padding: '3px 8px',
                              borderRadius: 6,
                              background:
                                tool.pricing === 'Free'
                                  ? 'var(--aiims-card-mint-bg, #dcfce7)'
                                  : tool.pricing === 'Freemium'
                                    ? 'var(--aiims-card-violet-bg, #e0e7ff)'
                                    : 'var(--aiims-card-amber-bg, #fef3c7)',
                              color:
                                tool.pricing === 'Free'
                                  ? 'var(--aiims-card-mint-text, #166534)'
                                  : tool.pricing === 'Freemium'
                                    ? 'var(--aiims-card-violet-text, #3730a3)'
                                    : 'var(--aiims-card-amber-text, #92400e)',
                            }}
                          >
                            {tool.pricing || 'Freemium'}
                          </span>
                        </td>

                        {/* Capabilities */}
                        <td style={{ padding: '14px 16px', maxWidth: 220 }}>
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                            {(tool.capabilities?.length || 0) === 0 && (
                              <span
                                title="No capabilities recorded. Use Edit to add them."
                                style={{ color: 'var(--text-secondary, #64748b)' }}
                              >
                                —
                              </span>
                            )}
                            {(tool.capabilities || []).slice(0, 3).map((cap, i) => (
                              <span
                                key={i}
                                style={{
                                  fontSize: 10,
                                  padding: '2px 6px',
                                  borderRadius: 4,
                                  background: 'rgba(0,0,0,0.04)',
                                  color: 'var(--text-secondary, #64748b)',
                                }}
                              >
                                {cap}
                              </span>
                            ))}
                            {(tool.capabilities?.length || 0) > 3 && (
                              <span
                                style={{ fontSize: 10, color: 'var(--text-secondary, #64748b)' }}
                              >
                                +{tool.capabilities.length - 3}
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Verification */}
                        <td style={{ padding: '14px 16px' }}>
                          <Badge
                            variant={
                              tool.verificationStatus === 'VERIFIED'
                                ? 'success'
                                : tool.verificationStatus === PENDING_STATUS
                                  ? 'warning'
                                  : 'neutral'
                            }
                          >
                            {verificationLabel(tool.verificationStatus)}
                          </Badge>
                        </td>

                        {/* Active Status */}
                        <td style={{ padding: '14px 16px' }}>
                          <Badge variant={tool.activeStatus ? 'success' : 'coral'}>
                            {tool.activeStatus ? 'Active' : 'Inactive'}
                          </Badge>
                        </td>

                        {/* Actions */}
                        <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                            <Button
                              onClick={() => handleOpenEditModal(tool)}
                              variant="secondary"
                              size="sm"
                              title="Edit Tool"
                            >
                              <Edit2 size={13} style={{ marginRight: 4 }} />
                              Edit
                            </Button>
                            {tool.verificationStatus === PENDING_STATUS ? (
                              <Button
                                onClick={() => handleVerifyTool(tool)}
                                disabled={verifyingId === tool.id}
                                variant="primary"
                                size="sm"
                                title={`Verify ${tool.name} and show it to learners`}
                              >
                                {verifyingId === tool.id ? 'Verifying...' : 'Verify'}
                              </Button>
                            ) : (
                              <Button
                                onClick={() => handleToggleStatus(tool)}
                                variant={tool.activeStatus ? 'danger' : 'secondary'}
                                size="sm"
                                title={tool.activeStatus ? 'Deactivate' : 'Activate'}
                                aria-label={`${tool.activeStatus ? 'Deactivate' : 'Activate'} ${tool.name}`}
                              >
                                {tool.activeStatus ? (
                                  <XCircle size={13} />
                                ) : (
                                  <CheckCircle2 size={13} />
                                )}
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '12px 16px',
                borderTop: '1px solid var(--border-color, #e2e8f0)',
                background: 'rgba(0,0,0,0.01)',
              }}
            >
              <div style={{ fontSize: 12, color: 'var(--text-secondary, #64748b)' }}>
                Showing {tools.length} of {totalCount} tools in catalog (Page {page} of {totalPages}
                )
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <Button
                  onClick={() => goToPage(Math.max(1, page - 1))}
                  disabled={page <= 1}
                  variant="secondary"
                  size="sm"
                >
                  <ChevronLeft size={14} style={{ marginRight: 4 }} /> Previous
                </Button>
                <Button
                  onClick={() => goToPage(Math.min(totalPages, page + 1))}
                  disabled={page >= totalPages}
                  variant="secondary"
                  size="sm"
                >
                  Next <ChevronRight size={14} style={{ marginLeft: 4 }} />
                </Button>
              </div>
            </div>
          </Surface>
        </>
      )}

      {/* TAB 2: INFERRED AI TOOLS (PHASE 7) */}
      {subTab === 'inferred' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Inferred Filter Bar */}
          <Surface style={{ padding: 16 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
              <div style={{ flex: '1 1 240px', position: 'relative' }}>
                <Search
                  size={16}
                  style={{
                    position: 'absolute',
                    left: 12,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--text-secondary, #64748b)',
                  }}
                />
                <input
                  aria-label="Search inferred tools by tool name, learner name, or email..."
                  type="text"
                  placeholder="Search inferred tools by tool name, learner name, or email..."
                  value={inferredSearch}
                  onChange={(e) => setInferredSearch(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && fetchInferredTools()}
                  style={{
                    width: '100%',
                    padding: '9px 12px 9px 36px',
                    borderRadius: 8,
                    border: '1px solid var(--border-color, #e2e8f0)',
                    background: 'var(--surface-primary, #ffffff)',
                    color: 'var(--text-primary, #0f172a)',
                    fontSize: 13,
                    outline: 'none',
                  }}
                />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span
                  style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-secondary, #64748b)' }}
                >
                  Status:
                </span>
                <select
                  aria-label="Status"
                  value={inferredStatusFilter}
                  onChange={(e) => setInferredStatusFilter(e.target.value)}
                  style={{
                    padding: '8px 12px',
                    borderRadius: 8,
                    border: '1px solid var(--border-color, #e2e8f0)',
                    background: 'var(--surface-primary, #ffffff)',
                    color: 'var(--text-primary, #0f172a)',
                    fontSize: 13,
                    outline: 'none',
                  }}
                >
                  <option value="ALL">All Statuses</option>
                  <option value="INFERRED_UNCONFIRMED">Inferred / Unconfirmed</option>
                  <option value="CONFIRMED">Approved / Confirmed</option>
                  <option value="DISMISSED">Dismissed</option>
                </select>
              </div>
              <Button
                aria-label="Refresh"
                onClick={fetchInferredTools}
                variant="secondary"
                size="sm"
              >
                <RefreshCw size={14} className={inferredLoading ? 'animate-spin' : ''} />
              </Button>
            </div>
          </Surface>

          {/* Inferred Tools Table */}
          <Surface style={{ padding: 0, overflow: 'hidden' }}>
            <div style={{ overflowX: 'auto' }}>
              <table
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  textAlign: 'left',
                  fontSize: 13,
                }}
              >
                <thead>
                  <tr
                    style={{
                      background: 'rgba(0,0,0,0.02)',
                      borderBottom: '1px solid var(--border-color, #e2e8f0)',
                      color: 'var(--text-secondary, #64748b)',
                      fontWeight: 600,
                    }}
                  >
                    <th style={{ padding: '12px 16px' }}>Learner</th>
                    <th style={{ padding: '12px 16px' }}>Inferred Tool</th>
                    <th style={{ padding: '12px 16px' }}>Category</th>
                    <th style={{ padding: '12px 16px' }}>Source Activity</th>
                    <th style={{ padding: '12px 16px' }}>Date</th>
                    <th style={{ padding: '12px 16px' }}>Status</th>
                    <th style={{ padding: '12px 16px', textAlign: 'right' }}>Admin Review</th>
                  </tr>
                </thead>
                <tbody>
                  {inferredLoading ? (
                    <tr>
                      <td
                        colSpan={7}
                        style={{
                          padding: 40,
                          textAlign: 'center',
                          color: 'var(--text-secondary, #64748b)',
                        }}
                      >
                        <RefreshCw
                          size={24}
                          className="animate-spin"
                          style={{ margin: '0 auto 8px', color: 'var(--aiims-purple, #6366f1)' }}
                        />
                        Loading inferred AI tools...
                      </td>
                    </tr>
                  ) : inferredTools.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        style={{
                          padding: 40,
                          textAlign: 'center',
                          color: 'var(--text-secondary, #64748b)',
                        }}
                      >
                        No inferred AI tools found matching the criteria.
                      </td>
                    </tr>
                  ) : (
                    inferredTools.map((item, idx) => (
                      <tr
                        key={`${item.learnerId}-${item.toolName}-${idx}`}
                        style={{ borderBottom: '1px solid var(--border-color, #e2e8f0)' }}
                      >
                        <td style={{ padding: '12px 16px' }}>
                          <div style={{ fontWeight: 600, color: 'var(--text-primary, #0f172a)' }}>
                            {item.learnerName}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--text-secondary, #64748b)' }}>
                            {item.learnerEmail}
                          </div>
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <div style={{ fontWeight: 700, color: 'var(--aiims-purple, #6366f1)' }}>
                            {item.toolName}
                          </div>
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <Badge variant="neutral">{item.category || 'General AI'}</Badge>
                        </td>
                        <td
                          style={{
                            padding: '12px 16px',
                            fontSize: 12,
                            maxWidth: 200,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {item.sourcePrompt || 'Clarity Task Execution'}
                        </td>
                        <td
                          style={{
                            padding: '12px 16px',
                            fontSize: 12,
                            color: 'var(--text-secondary, #64748b)',
                          }}
                        >
                          {formatDate(item.inferredAt)}
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <Badge
                            variant={
                              item.status === 'CONFIRMED' || item.status === 'APPROVED'
                                ? 'success'
                                : item.status === 'DISMISSED' || item.status === 'REJECTED'
                                  ? 'coral'
                                  : 'primary'
                            }
                          >
                            {item.status}
                          </Badge>
                        </td>
                        <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                            <Button
                              onClick={() => {
                                setReviewingItem(item);
                                setReviewDecision('APPROVE');
                              }}
                              variant="secondary"
                              size="sm"
                              style={{ color: 'var(--aiims-token-mint-accent, #059669)' }}
                            >
                              <CheckCircle2 size={13} style={{ marginRight: 4 }} />
                              Approve
                            </Button>
                            <Button
                              onClick={() => {
                                setReviewingItem(item);
                                setReviewDecision('REJECT');
                              }}
                              variant="secondary"
                              size="sm"
                              style={{ color: 'var(--aiims-token-coral-accent, #dc2626)' }}
                            >
                              <XCircle size={13} style={{ marginRight: 4 }} />
                              Dismiss
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Surface>
        </div>
      )}

      {/* TAB 3: 33 CANONICAL DOMAINS & RECOMMENDATION RULES (PHASE 7) */}
      {subTab === 'domains' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {/* Domains Header Metrics */}
          {domainsLoading ? (
            <Surface style={{ padding: 30, textAlign: 'center' }}>
              <RefreshCw
                size={24}
                className="animate-spin"
                style={{ margin: '0 auto 8px', color: 'var(--aiims-purple, #6366f1)' }}
              />
              Loading 33 ecosystem domains taxonomy...
            </Surface>
          ) : domainsData ? (
            <>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                  gap: 14,
                }}
              >
                <Surface style={{ padding: 16 }}>
                  <div
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      color: 'var(--text-secondary, #64748b)',
                      textTransform: 'uppercase',
                    }}
                  >
                    Total Domains
                  </div>
                  <div
                    style={{
                      fontSize: 26,
                      fontWeight: 800,
                      marginTop: 4,
                      color: 'var(--aiims-purple, #6366f1)',
                    }}
                  >
                    {domainsData.totalDomains}
                  </div>
                  <div
                    style={{ fontSize: 12, color: 'var(--text-secondary, #64748b)', marginTop: 2 }}
                  >
                    Full Canonical AI Taxonomy
                  </div>
                </Surface>
                <Surface style={{ padding: 16 }}>
                  <div
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      color: 'var(--text-secondary, #64748b)',
                      textTransform: 'uppercase',
                    }}
                  >
                    Covered Domains
                  </div>
                  <div
                    style={{
                      fontSize: 26,
                      fontWeight: 800,
                      marginTop: 4,
                      color: 'var(--aiims-token-mint-accent, #059669)',
                    }}
                  >
                    {domainsData.coveredDomains}
                  </div>
                  <div
                    style={{ fontSize: 12, color: 'var(--text-secondary, #64748b)', marginTop: 2 }}
                  >
                    ≥1 Verified Catalog Tool
                  </div>
                </Surface>
                <Surface style={{ padding: 16 }}>
                  <div
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      color: 'var(--text-secondary, #64748b)',
                      textTransform: 'uppercase',
                    }}
                  >
                    Capability Gaps
                  </div>
                  <div
                    style={{
                      fontSize: 26,
                      fontWeight: 800,
                      marginTop: 4,
                      color: 'var(--aiims-token-sunshine-accent, #f59e0b)',
                    }}
                  >
                    {domainsData.gapDomains}
                  </div>
                  <div
                    style={{ fontSize: 12, color: 'var(--text-secondary, #64748b)', marginTop: 2 }}
                  >
                    Needs Additional Catalog Tools
                  </div>
                </Surface>
                <Surface style={{ padding: 16 }}>
                  <div
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      color: 'var(--text-secondary, #64748b)',
                      textTransform: 'uppercase',
                    }}
                  >
                    Ecosystem Coverage
                  </div>
                  <div
                    style={{
                      fontSize: 26,
                      fontWeight: 800,
                      marginTop: 4,
                      color: 'var(--aiims-purple, #6366f1)',
                    }}
                  >
                    {domainsData.coveragePct}%
                  </div>
                  <div
                    style={{
                      width: '100%',
                      height: 6,
                      background: 'var(--aiims-border-card, #e2e8f0)',
                      borderRadius: 3,
                      marginTop: 8,
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        width: `${domainsData.coveragePct}%`,
                        height: '100%',
                        background: 'var(--aiims-purple, #6366f1)',
                      }}
                    />
                  </div>
                </Surface>
              </div>

              {/* 33 Domain Cards Grid */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
                  gap: 16,
                }}
              >
                {domainsData.domains.map((dom) => (
                  <Surface
                    key={dom.domainKey || dom.id || dom.name}
                    style={{
                      padding: 18,
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      borderRadius: 10,
                      border: '1px solid var(--border-color, #e2e8f0)',
                    }}
                  >
                    <div>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'flex-start',
                          gap: 8,
                          marginBottom: 8,
                        }}
                      >
                        <div>
                          <div
                            style={{
                              fontSize: 11,
                              fontWeight: 700,
                              color: 'var(--text-secondary, #64748b)',
                              textTransform: 'uppercase',
                            }}
                          >
                            {dom.category || 'Domain'}
                          </div>
                          <h4
                            style={{
                              margin: '4px 0 0',
                              fontSize: 16,
                              fontWeight: 700,
                              color: 'var(--text-primary, #0f172a)',
                            }}
                          >
                            {dom.name}
                          </h4>
                        </div>
                        <Badge variant={(dom.totalTools ?? 0) > 0 ? 'success' : 'coral'}>
                          {(dom.totalTools ?? 0) > 0 ? 'Covered' : 'Gap'}
                        </Badge>
                      </div>
                      <p
                        style={{
                          fontSize: 12,
                          color: 'var(--text-secondary, #64748b)',
                          margin: '0 0 12px',
                          lineHeight: 1.5,
                        }}
                      >
                        {dom.description ||
                          'Core capability within the AIIMS 33-domain AI competence framework.'}
                      </p>
                    </div>

                    <div
                      style={{
                        borderTop: '1px solid var(--border-color, #f1f5f9)',
                        paddingTop: 10,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <div
                        style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}
                      >
                        <span style={{ color: 'var(--text-secondary, #64748b)' }}>
                          Primary Recommendation:
                        </span>
                        <span style={{ fontWeight: 600, color: 'var(--aiims-purple, #6366f1)' }}>
                          {dom.primaryTool ||
                            dom.primaryRecommendation ||
                            ((dom.totalTools ?? 0) > 0 ? 'Not chosen yet' : 'No tools yet')}
                        </span>
                      </div>
                      <div
                        style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}
                      >
                        <span style={{ color: 'var(--text-secondary, #64748b)' }}>
                          Catalog Tools:
                        </span>
                        <span style={{ fontWeight: 600 }}>{dom.totalTools ?? 0}</span>
                      </div>
                      <div
                        style={{
                          fontSize: 11,
                          color: 'var(--text-secondary, #94a3b8)',
                          fontStyle: 'italic',
                          marginTop: 4,
                        }}
                      >
                        Rule: Auto-recommended when task prompts match &apos;{dom.name}&apos;
                        keyword clusters.
                      </div>
                    </div>
                  </Surface>
                ))}
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* Review Inferred Tool Modal */}
      {reviewingItem && (
        <ModalOverlay onClose={closeReview} label="Review Inferred AI Tool" busy={reviewSubmitting}>
          <Surface style={{ width: '100%', maxWidth: 480, borderRadius: 12, padding: 24 }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 18,
              }}
            >
              <h3
                style={{
                  fontSize: 18,
                  fontWeight: 700,
                  margin: 0,
                  color: 'var(--text-primary, #0f172a)',
                }}
              >
                Review Inferred AI Tool
              </h3>
              <button
                aria-label="Close"
                onClick={closeReview}
                disabled={reviewSubmitting}
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--text-secondary, #64748b)',
                }}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <InlineAlert message={reviewError} />
              <div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary, #64748b)' }}>
                  Learner:
                </div>
                <div style={{ fontWeight: 600, fontSize: 14 }}>
                  {reviewingItem.learnerName} ({reviewingItem.learnerEmail})
                </div>
              </div>

              <div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary, #64748b)' }}>
                  Inferred Tool:
                </div>
                <div
                  style={{ fontWeight: 700, fontSize: 16, color: 'var(--aiims-purple, #6366f1)' }}
                >
                  {reviewingItem.toolName}
                </div>
              </div>

              <div>
                <label
                  htmlFor="admin-tools-management-view-field-1"
                  style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                >
                  Review Decision *
                </label>
                <select
                  id="admin-tools-management-view-field-1"
                  value={reviewDecision}
                  onChange={(e) => setReviewDecision(e.target.value as 'APPROVE' | 'REJECT')}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: 6,
                    border: '1px solid var(--border-color, #e2e8f0)',
                    fontSize: 13,
                  }}
                >
                  <option value="APPROVE">Approve &amp; Confirm in Learner Toolkit</option>
                  <option value="REJECT">Dismiss Inference</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="admin-tools-management-view-field-2"
                  style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                >
                  Audit & Review Notes (Optional)
                </label>
                <textarea
                  id="admin-tools-management-view-field-2"
                  rows={3}
                  placeholder="e.g. Verified official AI tool presence in learner's prompt workflow."
                  value={reviewNotes}
                  onChange={(e) => setReviewNotes(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: 6,
                    border: '1px solid var(--border-color, #e2e8f0)',
                    fontSize: 13,
                  }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
                <Button
                  onClick={closeReview}
                  disabled={reviewSubmitting}
                  variant="secondary"
                  size="sm"
                >
                  Cancel
                </Button>
                <Button
                  onClick={handleReviewInferredToolSubmit}
                  disabled={reviewSubmitting}
                  variant={reviewDecision === 'APPROVE' ? 'primary' : 'danger'}
                  size="sm"
                >
                  {reviewSubmitting
                    ? 'Submitting...'
                    : reviewDecision === 'APPROVE'
                      ? 'Confirm Tool'
                      : 'Dismiss Tool'}
                </Button>
              </div>
            </div>
          </Surface>
        </ModalOverlay>
      )}

      {/* Add / Edit Tool Modal */}
      {showModal && (
        <ModalOverlay
          onClose={() => setShowModal(false)}
          label={editingTool ? `Edit Tool: ${editingTool.name}` : 'Register New AI Tool'}
          busy={submitting}
        >
          <Surface
            style={{
              width: '100%',
              maxWidth: 580,
              maxHeight: '90vh',
              overflowY: 'auto',
              borderRadius: 12,
              padding: 24,
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 20,
              }}
            >
              <h3
                style={{
                  fontSize: 18,
                  fontWeight: 700,
                  margin: 0,
                  color: 'var(--text-primary, #0f172a)',
                }}
              >
                {editingTool ? `Edit Tool: ${editingTool.name}` : 'Register New AI Tool'}
              </h3>
              <button
                aria-label="Close"
                onClick={() => setShowModal(false)}
                disabled={submitting}
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--text-secondary, #64748b)',
                }}
              >
                <X size={18} />
              </button>
            </div>

            <form
              onSubmit={handleSaveTool}
              onChange={() => setFormError(null)}
              style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
            >
              <InlineAlert message={formError} />
              {!editingTool && (
                <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary, #64748b)' }}>
                  New tools start as Pending Verification and stay hidden from learners until an
                  admin verifies them.
                </p>
              )}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                  gap: 12,
                }}
              >
                <div>
                  <label
                    htmlFor="admin-tools-management-view-field-3"
                    style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                  >
                    Tool Name *
                  </label>
                  <input
                    id="admin-tools-management-view-field-3"
                    type="text"
                    required
                    placeholder="e.g. Claude 3.7 Sonnet"
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 12px',
                      borderRadius: 6,
                      border: '1px solid var(--border-color, #e2e8f0)',
                      fontSize: 13,
                    }}
                  />
                </div>

                <div>
                  <label
                    htmlFor="admin-tools-management-view-field-4"
                    style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                  >
                    Provider / Organization *
                  </label>
                  <input
                    id="admin-tools-management-view-field-4"
                    type="text"
                    required
                    placeholder="e.g. Anthropic"
                    value={formProvider}
                    onChange={(e) => setFormProvider(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 12px',
                      borderRadius: 6,
                      border: '1px solid var(--border-color, #e2e8f0)',
                      fontSize: 13,
                    }}
                  />
                </div>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                  gap: 12,
                }}
              >
                <div>
                  <label
                    htmlFor="admin-tools-management-view-field-5"
                    style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                  >
                    Primary Category *
                  </label>
                  <select
                    id="admin-tools-management-view-field-5"
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 12px',
                      borderRadius: 6,
                      border: '1px solid var(--border-color, #e2e8f0)',
                      fontSize: 13,
                    }}
                  >
                    {Array.from(new Set([formCategory, ...categoryOptions]))
                      .sort((a, b) => a.localeCompare(b))
                      .map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="admin-tools-management-view-field-6"
                    style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                  >
                    Pricing Model
                  </label>
                  <select
                    id="admin-tools-management-view-field-6"
                    value={formPricing}
                    onChange={(e) => setFormPricing(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 12px',
                      borderRadius: 6,
                      border: '1px solid var(--border-color, #e2e8f0)',
                      fontSize: 13,
                    }}
                  >
                    <option value="Free">Free</option>
                    <option value="Freemium">Freemium</option>
                    <option value="Paid">Paid Only</option>
                    <option value="Enterprise">Enterprise</option>
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="admin-tools-management-view-field-7"
                  style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                >
                  Official Website URL
                </label>
                <input
                  id="admin-tools-management-view-field-7"
                  type="url"
                  placeholder="https://..."
                  value={formWebsite}
                  onChange={(e) => setFormWebsite(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: 6,
                    border: '1px solid var(--border-color, #e2e8f0)',
                    fontSize: 13,
                  }}
                />
              </div>

              <div>
                <label
                  htmlFor="admin-tools-management-view-field-8"
                  style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                >
                  Description & Use Cases
                </label>
                <textarea
                  id="admin-tools-management-view-field-8"
                  rows={3}
                  placeholder="Summary of tool capabilities, architecture, and optimal learning context..."
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: 6,
                    border: '1px solid var(--border-color, #e2e8f0)',
                    fontSize: 13,
                  }}
                />
              </div>

              <div>
                <label
                  htmlFor="admin-tools-management-view-field-9"
                  style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                >
                  Capabilities (Comma-separated)
                </label>
                <input
                  id="admin-tools-management-view-field-9"
                  type="text"
                  placeholder="e.g. reasoning, coding, document_synthesis, tool_calling"
                  value={formCapabilities}
                  onChange={(e) => setFormCapabilities(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: 6,
                    border: '1px solid var(--border-color, #e2e8f0)',
                    fontSize: 13,
                  }}
                />
              </div>

              <div>
                <label
                  htmlFor="admin-tools-management-view-field-10"
                  style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                >
                  Taxonomy Domains (Comma-separated, matching 33 ecosystem domains)
                </label>
                <input
                  id="admin-tools-management-view-field-10"
                  type="text"
                  placeholder="e.g. AI Workflow Design, Reasoning & Writing, Coding & Architecture"
                  value={formDomains}
                  onChange={(e) => setFormDomains(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: 6,
                    border: '1px solid var(--border-color, #e2e8f0)',
                    fontSize: 13,
                  }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
                <Button
                  onClick={() => setShowModal(false)}
                  disabled={submitting}
                  type="button"
                  variant="secondary"
                  size="sm"
                >
                  Cancel
                </Button>
                {/* Spaces alone are not a tool name or a provider */}
                <Button
                  type="submit"
                  disabled={submitting || !formName.trim() || !formProvider.trim()}
                  variant="primary"
                  size="sm"
                >
                  {submitting ? 'Saving Tool...' : editingTool ? 'Save Changes' : 'Register Tool'}
                </Button>
              </div>
            </form>
          </Surface>
        </ModalOverlay>
      )}
    </div>
  );
};
