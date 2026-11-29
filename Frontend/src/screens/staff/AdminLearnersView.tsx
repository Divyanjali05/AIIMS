import React, { useState, useEffect } from 'react';
import {
  Users,
  Search,
  Filter,
  CheckCircle2,
  XCircle,
  Eye,
  RefreshCw,
  Coins,
  Shield,
  Smartphone,
  AlertTriangle,
  RotateCcw,
  Plus,
  Minus,
  Check,
  X,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  GraduationCap,
  Briefcase,
  Layers,
  Calendar,
  Sparkles,
  ArrowUpRight,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';

export interface LearnerSummary {
  id: string;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
  college: string;
  track: string;
  stage: string;
  xpPoints: number;
  aiimsCredits: number;
  assessmentStatus: string;
  bindingStatus: string;
  deviceName?: string;
  devicePlatform?: string;
  deviceLastSeenAt?: string;
  createdAt: string;
  updatedAt: string;
}

export const AdminLearnersView: React.FC = () => {
  const [learners, setLearners] = useState<LearnerSummary[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);

  // Pagination & Filtering
  const [page, setPage] = useState<number>(1);
  const [limit, setLimit] = useState<number>(15);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [search, setSearch] = useState<string>('');
  const [trackFilter, setTrackFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  // Selected Learner for Details Modal
  const [selectedLearner, setSelectedLearner] = useState<any | null>(null);
  const [loadingDetails, setLoadingDetails] = useState<boolean>(false);

  // Credit Adjustment Modal inside Learner View
  const [showCreditModal, setShowCreditModal] = useState<boolean>(false);
  const [adjustAmount, setAdjustAmount] = useState<number>(50);
  const [adjustReason, setAdjustReason] = useState<string>('Administrative performance bonus');
  const [submittingAdjust, setSubmittingAdjust] = useState<boolean>(false);

  // Status Toggle Modal
  const [statusActionTarget, setStatusActionTarget] = useState<LearnerSummary | null>(null);
  const [statusReason, setStatusReason] = useState<string>('');
  const [submittingStatus, setSubmittingStatus] = useState<boolean>(false);

  // Device Reset Modal
  const [deviceResetTarget, setDeviceResetTarget] = useState<LearnerSummary | null>(null);
  const [deviceResetReason, setDeviceResetReason] = useState<string>(
    'User reported device lost/replaced'
  );
  const [submittingDeviceReset, setSubmittingDeviceReset] = useState<boolean>(false);

  const fetchLearners = async () => {
    setLoading(true);
    setErrorBanner(null);
    try {
      const res = await apiClient.adminListLearners({
        page,
        limit,
        search,
        track: trackFilter !== 'ALL' ? trackFilter : undefined,
        status:
          statusFilter === 'active'
            ? 'active'
            : statusFilter === 'inactive'
              ? 'inactive'
              : undefined,
      });

      if (res && res.success) {
        setLearners(res.learners || []);
        if (res.pagination) {
          setTotalPages(res.pagination.totalPages);
          setTotalCount(res.pagination.total);
        }
      } else {
        setErrorBanner(res?.error || 'Failed to fetch learners.');
      }
    } catch (err: any) {
      setErrorBanner(err?.message || 'Error communicating with server.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLearners();
  }, [page, trackFilter, statusFilter]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    fetchLearners();
  };

  const handleOpenDetails = async (learnerId: string) => {
    setLoadingDetails(true);
    try {
      const res = await apiClient.adminGetLearnerById(learnerId);
      if (res && res.success) {
        setSelectedLearner(res);
      } else {
        setErrorBanner(res?.error || 'Failed to fetch learner details.');
      }
    } catch (err: any) {
      setErrorBanner(err?.message || 'Error loading learner profile.');
    } finally {
      setLoadingDetails(false);
    }
  };

  const handleToggleStatus = async () => {
    if (!statusActionTarget) return;
    setSubmittingStatus(true);
    try {
      const targetState = !statusActionTarget.isActive;
      const res = await apiClient.adminUpdateLearnerStatus(
        statusActionTarget.id,
        targetState,
        statusReason || undefined
      );

      if (res && res.success) {
        setSuccessBanner(res.message || 'Status updated successfully.');
        setStatusActionTarget(null);
        setStatusReason('');
        fetchLearners();
        if (selectedLearner && selectedLearner.learner.id === statusActionTarget.id) {
          setSelectedLearner({
            ...selectedLearner,
            learner: { ...selectedLearner.learner, isActive: targetState },
          });
        }
      } else {
        setErrorBanner(res?.error || 'Failed to update status.');
      }
    } catch (err: any) {
      setErrorBanner(err?.message || 'Error modifying account status.');
    } finally {
      setSubmittingStatus(false);
    }
  };

  const handleDeviceReset = async () => {
    if (!deviceResetTarget) return;
    setSubmittingDeviceReset(true);
    try {
      const res = await apiClient.adminResetUserDevice(
        deviceResetTarget.id,
        deviceResetReason || 'Admin reset from control panel'
      );
      if (res && (res.success || res.message)) {
        setSuccessBanner(
          `Device binding reset for ${deviceResetTarget.name}. User may bind a new device on next login.`
        );
        setDeviceResetTarget(null);
        fetchLearners();
      } else {
        setErrorBanner(res?.error || 'Failed to reset device binding.');
      }
    } catch (err: any) {
      setErrorBanner(err?.message || 'Error resetting device.');
    } finally {
      setSubmittingDeviceReset(false);
    }
  };

  const handleExecuteCreditAdjustment = async () => {
    if (!selectedLearner) return;
    if (!adjustReason.trim()) {
      setErrorBanner('Documented reason is required for administrative adjustments.');
      return;
    }
    setSubmittingAdjust(true);
    try {
      const res = await apiClient.adminAdjustLearnerBalance({
        userId: selectedLearner.learner.id,
        amount: Number(adjustAmount),
        reason: adjustReason.trim(),
        category: 'ADMIN',
      });

      if (res && res.success) {
        setSuccessBanner(
          `Credit adjustment executed successfully. New balance: ${res.newBalance} AC.`
        );
        setShowCreditModal(false);
        // Refresh details modal
        handleOpenDetails(selectedLearner.learner.id);
        fetchLearners();
      } else {
        setErrorBanner(res?.error || 'Failed to execute credit adjustment.');
      }
    } catch (err: any) {
      setErrorBanner(err?.message || 'Error during credit adjustment.');
    } finally {
      setSubmittingAdjust(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Top Header */}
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
            Learner Management
          </h2>
          <p style={{ color: 'var(--text-secondary, #64748b)', fontSize: 13, margin: '4px 0 0' }}>
            Comprehensive directory of registered learners, capability diagnostics, and account
            management.
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Button onClick={fetchLearners} variant="secondary" size="sm">
            <RefreshCw
              size={14}
              style={{ marginRight: 6 }}
              className={loading ? 'animate-spin' : ''}
            />
            Refresh
          </Button>
        </div>
      </div>

      {/* Notifications / Alerts */}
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
            <AlertTriangle size={16} />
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

      {/* Search & Filter Controls */}
      <Surface style={{ padding: 16 }}>
        <form
          onSubmit={handleSearchSubmit}
          style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}
        >
          {/* Search Box */}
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
              placeholder="Search by learner name, email, or institution..."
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

          {/* Track Filter */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span
              style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-secondary, #64748b)' }}
            >
              Track:
            </span>
            <select
              value={trackFilter}
              onChange={(e) => {
                setTrackFilter(e.target.value);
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
              <option value="ALL">All Tracks</option>
              <option value="Student">Student</option>
              <option value="Entrepreneur">Entrepreneur</option>
            </select>
          </div>

          {/* Status Filter */}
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
              <option value="inactive">Disabled / Restricted</option>
            </select>
          </div>

          <Button type="submit" variant="primary" size="sm">
            Filter
          </Button>
        </form>
      </Surface>

      {/* Learners Data Table */}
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
                <th style={{ padding: '12px 16px' }}>Learner</th>
                <th style={{ padding: '12px 16px' }}>Track & Institution</th>
                <th style={{ padding: '12px 16px' }}>Diagnostic Status</th>
                <th style={{ padding: '12px 16px' }}>AI Wallet</th>
                <th style={{ padding: '12px 16px' }}>Device Binding</th>
                <th style={{ padding: '12px 16px' }}>Account Status</th>
                <th style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && learners.length === 0 ? (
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
                    Loading learners database...
                  </td>
                </tr>
              ) : learners.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    style={{
                      padding: 40,
                      textAlign: 'center',
                      color: 'var(--text-secondary, #64748b)',
                    }}
                  >
                    No learners match the specified search or filter criteria.
                  </td>
                </tr>
              ) : (
                learners.map((learner) => (
                  <tr
                    key={learner.id}
                    style={{
                      borderBottom: '1px solid var(--border-color, #e2e8f0)',
                      transition: 'background-color 0.15s ease',
                    }}
                  >
                    {/* Learner Info */}
                    <td style={{ padding: '14px 16px' }}>
                      <div style={{ fontWeight: 600, color: 'var(--text-primary, #0f172a)' }}>
                        {learner.name}
                      </div>
                      <div
                        style={{
                          fontSize: 12,
                          color: 'var(--text-secondary, #64748b)',
                          marginTop: 2,
                        }}
                      >
                        {learner.email}
                      </div>
                    </td>

                    {/* Track & College */}
                    <td style={{ padding: '14px 16px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        {learner.track === 'Entrepreneur' ? (
                          <Briefcase size={14} style={{ color: '#9333ea' }} />
                        ) : (
                          <GraduationCap size={14} style={{ color: '#0284c7' }} />
                        )}
                        <span style={{ fontWeight: 500 }}>{learner.track}</span>
                      </div>
                      <div
                        style={{
                          fontSize: 12,
                          color: 'var(--text-secondary, #64748b)',
                          marginTop: 2,
                          maxWidth: 200,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {learner.college}
                      </div>
                    </td>

                    {/* Diagnostic Status */}
                    <td style={{ padding: '14px 16px' }}>
                      <Badge
                        variant={
                          learner.assessmentStatus === 'completed'
                            ? 'success'
                            : learner.assessmentStatus === 'in_progress'
                              ? 'primary'
                              : 'neutral'
                        }
                      >
                        {learner.assessmentStatus === 'completed'
                          ? '✓ Completed'
                          : learner.assessmentStatus === 'in_progress'
                            ? 'In Progress'
                            : 'Not Started'}
                      </Badge>
                      <div
                        style={{
                          fontSize: 11,
                          color: 'var(--text-secondary, #64748b)',
                          marginTop: 4,
                        }}
                      >
                        Stage: {learner.stage} • {learner.xpPoints} XP
                      </div>
                    </td>

                    {/* AI Wallet Balance */}
                    <td style={{ padding: '14px 16px' }}>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 5,
                          fontWeight: 700,
                          color: '#047857',
                        }}
                      >
                        <Coins size={14} />
                        {learner.aiimsCredits} AC
                      </div>
                    </td>

                    {/* Device Binding */}
                    <td style={{ padding: '14px 16px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Smartphone
                          size={14}
                          style={{
                            color: learner.bindingStatus === 'BOUND' ? '#10b981' : '#94a3b8',
                          }}
                        />
                        <span style={{ fontSize: 12, fontWeight: 500 }}>
                          {learner.bindingStatus === 'BOUND'
                            ? learner.deviceName || 'Bound Device'
                            : 'Unbound'}
                        </span>
                      </div>
                    </td>

                    {/* Account Status */}
                    <td style={{ padding: '14px 16px' }}>
                      <Badge variant={learner.isActive ? 'success' : 'coral'}>
                        {learner.isActive ? 'Active' : 'Disabled'}
                      </Badge>
                    </td>

                    {/* Actions */}
                    <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                        <Button
                          onClick={() => handleOpenDetails(learner.id)}
                          variant="secondary"
                          size="sm"
                          title="View Full Learner Profile"
                        >
                          <Eye size={13} style={{ marginRight: 4 }} />
                          Details
                        </Button>
                        <Button
                          onClick={() => setStatusActionTarget(learner)}
                          variant={learner.isActive ? 'danger' : 'secondary'}
                          size="sm"
                          title={learner.isActive ? 'Disable Account' : 'Activate Account'}
                        >
                          {learner.isActive ? <XCircle size={13} /> : <CheckCircle2 size={13} />}
                        </Button>
                        {learner.bindingStatus === 'BOUND' && (
                          <Button
                            onClick={() => setDeviceResetTarget(learner)}
                            variant="secondary"
                            size="sm"
                            title="Reset Device Binding"
                          >
                            <RotateCcw size={13} />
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
            Showing {learners.length} of {totalCount} registered learners (Page {page} of{' '}
            {totalPages})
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

      {/* Learner Profile Details Modal */}
      {selectedLearner && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.65)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: 16,
          }}
        >
          <Surface
            style={{
              width: '100%',
              maxWidth: 820,
              maxHeight: '90vh',
              overflowY: 'auto',
              borderRadius: 12,
              padding: 24,
            }}
          >
            {/* Modal Header */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                borderBottom: '1px solid var(--border-color, #e2e8f0)',
                paddingBottom: 16,
                marginBottom: 20,
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <h3
                    style={{
                      fontSize: 20,
                      fontWeight: 700,
                      margin: 0,
                      color: 'var(--text-primary, #0f172a)',
                    }}
                  >
                    {selectedLearner.learner.name}
                  </h3>
                  <Badge variant={selectedLearner.learner.isActive ? 'success' : 'coral'}>
                    {selectedLearner.learner.isActive ? 'Active Account' : 'Disabled'}
                  </Badge>
                  <Badge variant="primary">{selectedLearner.learner.track}</Badge>
                </div>
                <div
                  style={{ fontSize: 13, color: 'var(--text-secondary, #64748b)', marginTop: 4 }}
                >
                  {selectedLearner.learner.email} • ID: {selectedLearner.learner.id}
                </div>
              </div>
              <button
                onClick={() => setSelectedLearner(null)}
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--text-secondary, #64748b)',
                }}
              >
                <X size={20} />
              </button>
            </div>

            {/* Modal Body: 2 Columns */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
                gap: 20,
              }}
            >
              {/* Left Column: Academic & Diagnostic Overview */}
              <div>
                <h4
                  style={{
                    fontSize: 14,
                    fontWeight: 600,
                    color: 'var(--text-secondary, #64748b)',
                    textTransform: 'uppercase',
                    marginBottom: 12,
                  }}
                >
                  Academic & Diagnostic Profile
                </h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13 }}>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: '8px 12px',
                      background: 'rgba(0,0,0,0.02)',
                      borderRadius: 6,
                    }}
                  >
                    <span style={{ color: 'var(--text-secondary, #64748b)' }}>Institution:</span>
                    <span style={{ fontWeight: 600 }}>{selectedLearner.learner.college}</span>
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: '8px 12px',
                      background: 'rgba(0,0,0,0.02)',
                      borderRadius: 6,
                    }}
                  >
                    <span style={{ color: 'var(--text-secondary, #64748b)' }}>Target Goal:</span>
                    <span style={{ fontWeight: 500 }}>{selectedLearner.learner.targetGoal}</span>
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: '8px 12px',
                      background: 'rgba(0,0,0,0.02)',
                      borderRadius: 6,
                    }}
                  >
                    <span style={{ color: 'var(--text-secondary, #64748b)' }}>
                      Progression Stage:
                    </span>
                    <span style={{ fontWeight: 600, color: 'var(--aiims-purple, #6366f1)' }}>
                      {selectedLearner.learner.stage}
                    </span>
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: '8px 12px',
                      background: 'rgba(0,0,0,0.02)',
                      borderRadius: 6,
                    }}
                  >
                    <span style={{ color: 'var(--text-secondary, #64748b)' }}>XP Points:</span>
                    <span style={{ fontWeight: 700 }}>{selectedLearner.learner.xpPoints} XP</span>
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: '8px 12px',
                      background: 'rgba(0,0,0,0.02)',
                      borderRadius: 6,
                    }}
                  >
                    <span style={{ color: 'var(--text-secondary, #64748b)' }}>
                      Registration Date:
                    </span>
                    <span>{new Date(selectedLearner.learner.createdAt).toLocaleDateString()}</span>
                  </div>
                </div>

                {/* Capability Diagnostic Scores */}
                <h4
                  style={{
                    fontSize: 14,
                    fontWeight: 600,
                    color: 'var(--text-secondary, #64748b)',
                    textTransform: 'uppercase',
                    marginTop: 18,
                    marginBottom: 12,
                  }}
                >
                  Baseline Diagnostic Scores
                </h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12 }}>
                  {selectedLearner.learner.assessmentData?.scores ? (
                    Object.entries(selectedLearner.learner.assessmentData.scores).map(
                      ([key, val]: any) => (
                        <div key={key}>
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              marginBottom: 3,
                            }}
                          >
                            <span
                              style={{
                                textTransform: 'capitalize',
                                color: 'var(--text-primary, #0f172a)',
                              }}
                            >
                              {key.replace(/([A-Z])/g, ' $1')}
                            </span>
                            <span style={{ fontWeight: 700 }}>{val}%</span>
                          </div>
                          <div
                            style={{
                              width: '100%',
                              height: 6,
                              borderRadius: 3,
                              background: 'rgba(0,0,0,0.06)',
                            }}
                          >
                            <div
                              style={{
                                width: `${val}%`,
                                height: '100%',
                                borderRadius: 3,
                                background: 'var(--aiims-purple, #6366f1)',
                              }}
                            />
                          </div>
                        </div>
                      )
                    )
                  ) : (
                    <div style={{ color: 'var(--text-secondary, #64748b)' }}>
                      No diagnostic scores recorded.
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: AI Wallet & Activity History */}
              <div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 12,
                  }}
                >
                  <h4
                    style={{
                      fontSize: 14,
                      fontWeight: 600,
                      color: 'var(--text-secondary, #64748b)',
                      textTransform: 'uppercase',
                      margin: 0,
                    }}
                  >
                    AI Wallet & Ledger
                  </h4>
                  <Button
                    onClick={() => setShowCreditModal(true)}
                    variant="primary"
                    size="sm"
                    style={{ fontSize: 11, padding: '4px 8px' }}
                  >
                    <Coins size={12} style={{ marginRight: 4 }} />
                    Adjust Balance
                  </Button>
                </div>

                <div
                  style={{
                    padding: 14,
                    background: 'rgba(99, 102, 241, 0.05)',
                    borderRadius: 8,
                    border: '1px solid rgba(99, 102, 241, 0.2)',
                    marginBottom: 16,
                  }}
                >
                  <div style={{ fontSize: 12, color: 'var(--text-secondary, #64748b)' }}>
                    Authoritative Credit Balance
                  </div>
                  <div style={{ fontSize: 28, fontWeight: 800, color: '#047857', marginTop: 2 }}>
                    {selectedLearner.learner.aiimsCredits} AC
                  </div>
                </div>

                {/* Recent Ledger Transactions */}
                <h5
                  style={{
                    fontSize: 12,
                    fontWeight: 600,
                    color: 'var(--text-secondary, #64748b)',
                    marginBottom: 8,
                  }}
                >
                  Recent Ledger Transactions
                </h5>
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                    maxHeight: 180,
                    overflowY: 'auto',
                  }}
                >
                  {selectedLearner.activity?.recentLedger?.length > 0 ? (
                    selectedLearner.activity.recentLedger.map((tx: any) => (
                      <div
                        key={tx.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '6px 10px',
                          background: 'rgba(0,0,0,0.02)',
                          borderRadius: 6,
                          fontSize: 12,
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 500, color: 'var(--text-primary, #0f172a)' }}>
                            {tx.reason}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--text-secondary, #64748b)' }}>
                            {new Date(tx.createdAt).toLocaleDateString()} • {tx.type}
                          </div>
                        </div>
                        <span
                          style={{
                            fontWeight: 700,
                            color: tx.type === 'EARN' ? '#10b981' : '#ef4444',
                          }}
                        >
                          {tx.type === 'EARN' ? `+${tx.amount}` : `-${tx.amount}`} AC
                        </span>
                      </div>
                    ))
                  ) : (
                    <div style={{ fontSize: 12, color: 'var(--text-secondary, #64748b)' }}>
                      No credit transactions found.
                    </div>
                  )}
                </div>

                {/* Submissions & Execution Count */}
                <h5
                  style={{
                    fontSize: 12,
                    fontWeight: 600,
                    color: 'var(--text-secondary, #64748b)',
                    marginTop: 16,
                    marginBottom: 8,
                  }}
                >
                  Challenge Attempts & Submissions (
                  {selectedLearner.activity?.recentAttempts?.length || 0})
                </h5>
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                    maxHeight: 140,
                    overflowY: 'auto',
                  }}
                >
                  {selectedLearner.activity?.recentAttempts?.map((att: any) => (
                    <div
                      key={att.id}
                      style={{
                        padding: '6px 10px',
                        background: 'rgba(0,0,0,0.02)',
                        borderRadius: 6,
                        fontSize: 12,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ fontWeight: 600 }}>
                          {att.topic} ({att.level})
                        </span>
                        <span
                          style={{
                            color: att.score >= 80 ? '#10b981' : '#f59e0b',
                            fontWeight: 700,
                          }}
                        >
                          Score: {att.score}%
                        </span>
                      </div>
                      <div
                        style={{
                          fontSize: 11,
                          color: 'var(--text-secondary, #64748b)',
                          marginTop: 2,
                        }}
                      >
                        {new Date(att.submittedAt).toLocaleString()}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Modal Actions */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'flex-end',
                gap: 10,
                marginTop: 24,
                paddingTop: 16,
                borderTop: '1px solid var(--border-color, #e2e8f0)',
              }}
            >
              <Button onClick={() => setSelectedLearner(null)} variant="secondary">
                Close
              </Button>
            </div>
          </Surface>
        </div>
      )}

      {/* Credit Adjustment Sub-Modal */}
      {showCreditModal && selectedLearner && (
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
          <Surface style={{ width: '100%', maxWidth: 460, borderRadius: 12, padding: 24 }}>
            <h3
              style={{
                fontSize: 18,
                fontWeight: 700,
                margin: '0 0 8px',
                color: 'var(--text-primary, #0f172a)',
              }}
            >
              Administrative Credit Adjustment
            </h3>
            <p style={{ fontSize: 13, color: 'var(--text-secondary, #64748b)', marginBottom: 16 }}>
              Adjust balance for <strong>{selectedLearner.learner.name}</strong>. Positive adds
              credits, negative deducts credits.
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                  Adjustment Amount (AC):
                </label>
                <input
                  type="number"
                  value={adjustAmount}
                  onChange={(e) => setAdjustAmount(Number(e.target.value))}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: 6,
                    border: '1px solid var(--border-color, #e2e8f0)',
                    fontSize: 14,
                  }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                  Documented Reason (Audit Requirement):
                </label>
                <textarea
                  rows={3}
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  placeholder="Explain why this balance adjustment is being made..."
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

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
              <Button onClick={() => setShowCreditModal(false)} variant="secondary" size="sm">
                Cancel
              </Button>
              <Button
                onClick={handleExecuteCreditAdjustment}
                disabled={submittingAdjust}
                variant="primary"
                size="sm"
              >
                {submittingAdjust ? 'Applying...' : 'Authorize Adjustment'}
              </Button>
            </div>
          </Surface>
        </div>
      )}

      {/* Account Status Confirmation Modal */}
      {statusActionTarget && (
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
          <Surface style={{ width: '100%', maxWidth: 440, borderRadius: 12, padding: 24 }}>
            <h3
              style={{
                fontSize: 18,
                fontWeight: 700,
                margin: '0 0 8px',
                color: 'var(--text-primary, #0f172a)',
              }}
            >
              {statusActionTarget.isActive ? 'Deactivate Account' : 'Activate Account'}
            </h3>
            <p style={{ fontSize: 13, color: 'var(--text-secondary, #64748b)', marginBottom: 16 }}>
              Are you sure you want to {statusActionTarget.isActive ? 'disable' : 'restore'} access
              for <strong>{statusActionTarget.name}</strong> ({statusActionTarget.email})?
            </p>

            <div style={{ marginBottom: 16 }}>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                Reason (Optional):
              </label>
              <input
                type="text"
                placeholder="Reason for status change..."
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
                style={{
                  width: '100%',
                  padding: '8px 12px',
                  borderRadius: 6,
                  border: '1px solid var(--border-color, #e2e8f0)',
                  fontSize: 13,
                }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <Button onClick={() => setStatusActionTarget(null)} variant="secondary" size="sm">
                Cancel
              </Button>
              <Button
                onClick={handleToggleStatus}
                disabled={submittingStatus}
                variant={statusActionTarget.isActive ? 'danger' : 'primary'}
                size="sm"
              >
                {submittingStatus
                  ? 'Updating...'
                  : statusActionTarget.isActive
                    ? 'Confirm Disable'
                    : 'Confirm Activate'}
              </Button>
            </div>
          </Surface>
        </div>
      )}

      {/* Device Reset Confirmation Modal */}
      {deviceResetTarget && (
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
          <Surface style={{ width: '100%', maxWidth: 440, borderRadius: 12, padding: 24 }}>
            <h3
              style={{
                fontSize: 18,
                fontWeight: 700,
                margin: '0 0 8px',
                color: 'var(--text-primary, #0f172a)',
              }}
            >
              Reset Device Binding
            </h3>
            <p style={{ fontSize: 13, color: 'var(--text-secondary, #64748b)', marginBottom: 16 }}>
              This will unbind the hardware fingerprint for{' '}
              <strong>{deviceResetTarget.name}</strong>, allowing them to bind a new device on their
              next sign-in.
            </p>

            <div style={{ marginBottom: 16 }}>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                Reason for Reset:
              </label>
              <input
                type="text"
                value={deviceResetReason}
                onChange={(e) => setDeviceResetReason(e.target.value)}
                style={{
                  width: '100%',
                  padding: '8px 12px',
                  borderRadius: 6,
                  border: '1px solid var(--border-color, #e2e8f0)',
                  fontSize: 13,
                }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <Button onClick={() => setDeviceResetTarget(null)} variant="secondary" size="sm">
                Cancel
              </Button>
              <Button
                onClick={handleDeviceReset}
                disabled={submittingDeviceReset}
                variant="primary"
                size="sm"
              >
                {submittingDeviceReset ? 'Resetting...' : 'Confirm Reset'}
              </Button>
            </div>
          </Surface>
        </div>
      )}
    </div>
  );
};
