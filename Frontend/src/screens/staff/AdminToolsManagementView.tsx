import React, { useState, useEffect } from 'react';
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

  // Pagination & Filtering
  const [page, setPage] = useState<number>(1);
  const [limit, setLimit] = useState<number>(15);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [search, setSearch] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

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

  const fetchTools = async () => {
    setLoading(true);
    setErrorBanner(null);
    try {
      const res = await apiClient.adminListTools({
        page,
        limit,
        search,
        category: categoryFilter !== 'ALL' ? categoryFilter : undefined,
        status:
          statusFilter === 'active'
            ? 'active'
            : statusFilter === 'inactive'
              ? 'inactive'
              : undefined,
      });

      if (res && res.success) {
        setTools(res.tools || []);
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

  useEffect(() => {
    fetchTools();
  }, [page, categoryFilter, statusFilter]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    fetchTools();
  };

  const handleOpenAddModal = () => {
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
    if (!formName.trim() || !formProvider.trim()) {
      setErrorBanner('Tool name and provider are required.');
      return;
    }

    setSubmitting(true);
    setErrorBanner(null);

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
          setErrorBanner(res?.error || 'Failed to update tool.');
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
          setSuccessBanner(`Created new tool '${formName}' successfully.`);
          setShowModal(false);
          fetchTools();
        } else {
          setErrorBanner(res?.error || 'Failed to create tool.');
        }
      }
    } catch (err: any) {
      setErrorBanner(err?.message || 'Error saving tool.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (tool: ToolItem) => {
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
            Manage verified AI tools, capability mappings across all 33 ecosystem domains, pricing
            tiers, and availability.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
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
            Add New AI Tool
          </Button>
        </div>
      </div>

      {/* Feedback Banners */}
      {errorBanner && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 16px',
            borderRadius: 8,
            background: '#fee2e2',
            border: '1px solid #fecaca',
            color: '#991b1b',
            fontSize: 13,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertCircle size={16} />
            <span>{errorBanner}</span>
          </div>
          <button
            onClick={() => setErrorBanner(null)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#991b1b' }}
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
            background: '#dcfce7',
            border: '1px solid #bbf7d0',
            color: '#166534',
            fontSize: 13,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <CheckCircle2 size={16} />
            <span>{successBanner}</span>
          </div>
          <button
            onClick={() => setSuccessBanner(null)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#166534' }}
          >
            <X size={14} />
          </button>
        </div>
      )}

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
              <option value="ALL">All Categories</option>
              <option value="Reasoning & Writing">Reasoning & Writing</option>
              <option value="Coding & Development">Coding & Development</option>
              <option value="Image Generation">Image Generation</option>
              <option value="Video Generation">Video Generation</option>
              <option value="Audio & Voice">Audio & Voice</option>
              <option value="Research & Search">Research & Search</option>
              <option value="Productivity & Automation">Productivity & Automation</option>
              <option value="Data & Analytics">Data & Analytics</option>
            </select>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span
              style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-secondary, #64748b)' }}
            >
              Status:
            </span>
            <select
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
      <Surface style={{ overflow: 'hidden', padding: 0 }}>
        <div style={{ overflowX: 'auto' }}>
          <table
            style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 13 }}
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
                    No AI tools matched your search or filters.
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
                        {tool.officialWebsite && (
                          <a
                            href={tool.officialWebsite}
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
                              ? '#dcfce7'
                              : tool.pricing === 'Freemium'
                                ? '#e0e7ff'
                                : '#fef3c7',
                          color:
                            tool.pricing === 'Free'
                              ? '#166534'
                              : tool.pricing === 'Freemium'
                                ? '#3730a3'
                                : '#92400e',
                        }}
                      >
                        {tool.pricing || 'Freemium'}
                      </span>
                    </td>

                    {/* Capabilities */}
                    <td style={{ padding: '14px 16px', maxWidth: 220 }}>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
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
                          <span style={{ fontSize: 10, color: 'var(--text-secondary, #64748b)' }}>
                            +{tool.capabilities.length - 3}
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Verification */}
                    <td style={{ padding: '14px 16px' }}>
                      <Badge
                        variant={tool.verificationStatus === 'VERIFIED' ? 'success' : 'neutral'}
                      >
                        {tool.verificationStatus || 'VERIFIED'}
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
                        <Button
                          onClick={() => handleToggleStatus(tool)}
                          variant={tool.activeStatus ? 'danger' : 'secondary'}
                          size="sm"
                          title={tool.activeStatus ? 'Deactivate' : 'Activate'}
                        >
                          {tool.activeStatus ? <XCircle size={13} /> : <CheckCircle2 size={13} />}
                        </Button>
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
            Showing {tools.length} of {totalCount} tools in catalog (Page {page} of {totalPages})
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              variant="secondary"
              size="sm"
            >
              <ChevronLeft size={14} style={{ marginRight: 4 }} /> Previous
            </Button>
            <Button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages}
              variant="secondary"
              size="sm"
            >
              Next <ChevronRight size={14} style={{ marginLeft: 4 }} />
            </Button>
          </div>
        </div>
      </Surface>

      {/* Add / Edit Tool Modal */}
      {showModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.7)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1100,
            padding: 16,
          }}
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
                onClick={() => setShowModal(false)}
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
              style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
            >
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div>
                  <label
                    style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                  >
                    Tool Name *
                  </label>
                  <input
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
                    style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                  >
                    Provider / Organization *
                  </label>
                  <input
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

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div>
                  <label
                    style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                  >
                    Primary Category *
                  </label>
                  <select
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
                    <option value="Reasoning & Writing">Reasoning & Writing</option>
                    <option value="Coding & Development">Coding & Development</option>
                    <option value="Image Generation">Image Generation</option>
                    <option value="Video Generation">Video Generation</option>
                    <option value="Audio & Voice">Audio & Voice</option>
                    <option value="Research & Search">Research & Search</option>
                    <option value="Productivity & Automation">Productivity & Automation</option>
                    <option value="Data & Analytics">Data & Analytics</option>
                  </select>
                </div>

                <div>
                  <label
                    style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                  >
                    Pricing Model
                  </label>
                  <select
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
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                  Official Website URL
                </label>
                <input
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
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                  Description & Use Cases
                </label>
                <textarea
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
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                  Capabilities (Comma-separated)
                </label>
                <input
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
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                  Taxonomy Domains (Comma-separated, matching 33 ecosystem domains)
                </label>
                <input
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
                  type="button"
                  variant="secondary"
                  size="sm"
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={submitting} variant="primary" size="sm">
                  {submitting ? 'Saving Tool...' : editingTool ? 'Save Changes' : 'Register Tool'}
                </Button>
              </div>
            </form>
          </Surface>
        </div>
      )}
    </div>
  );
};
