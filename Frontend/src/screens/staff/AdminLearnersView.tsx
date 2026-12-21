import React, { useState, useEffect, useRef } from 'react';
import {
  Users,
  Search,
  Filter,
  CheckCircle2,
  XCircle,
  Eye,
  RefreshCw,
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
  Layers,
  Calendar,
  Sparkles,
  ArrowUpRight,
  Trash2,
  Coins,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import {
  validateCreditAdjustmentInput,
  createAdjustmentIdempotencyKey,
} from '../../utils/adminCreditAdjustment';
import { ModalOverlay } from '../../components/common/ModalOverlay';
import { InlineAlert } from '../../components/common/InlineAlert';
import { formatDate, formatDateTime } from '../../utils/formatDate';
import { LEGACY_SCORE_LABELS, LEGACY_SCORE_ORDER } from '../../services/assessmentScoring';
import { REVIEW_STAGE_LABEL, getReviewStage } from '../../utils/submissionStatus';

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
  const [trackFilter, setTrackFilter] = useState<string>('Student');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  // Selected Learner for Details Modal
  const [selectedLearner, setSelectedLearner] = useState<any | null>(null);
  const [loadingDetails, setLoadingDetails] = useState<boolean>(false);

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

  // Safe Delete Confirmation Modal
  const [deleteTarget, setDeleteTarget] = useState<LearnerSummary | null>(null);
  const [submittingDelete, setSubmittingDelete] = useState<boolean>(false);

  // Error from the open status, device or delete dialog
  const [actionError, setActionError] = useState<string | null>(null);

  // Admin Credit Adjustment Modal
  const [creditAdjustTarget, setCreditAdjustTarget] = useState<{
    id: string;
    name: string;
    email: string;
    aiimsCredits: number;
  } | null>(null);
  const [creditAdjustAmount, setCreditAdjustAmount] = useState<string>('');
  const [creditAdjustReason, setCreditAdjustReason] = useState<string>('');
  const [creditAdjustConfirming, setCreditAdjustConfirming] = useState<boolean>(false);
  const [creditAdjustIdempotencyKey, setCreditAdjustIdempotencyKey] = useState<string | null>(null);
  const [creditAdjustError, setCreditAdjustError] = useState<string | null>(null);
  const [submittingCreditAdjust, setSubmittingCreditAdjust] = useState<boolean>(false);
  const adjustSubmitLockRef = useRef<boolean>(false);

  // Platform Billing & Wallet Summary State
  const [billingSummary, setBillingSummary] = useState<{
    circulatingCredits: number;
    learnerCirculatingCredits?: number;
    allUsersCirculatingCredits?: number;
    staffNonLedgerCredits?: number;
    netLedgerBalance?: number;
    totalEarned: number;
    totalSpent: number;
    totalRefunded: number;
    totalLedgerEntries: number;
    totalUsers: number;
    totalLearners?: number;
  } | null>(null);
  const [billingLoading, setBillingLoading] = useState<boolean>(false);
  const [billingError, setBillingError] = useState<string | null>(null);

  const fetchBillingSummary = async () => {
    setBillingLoading(true);
    setBillingError(null);
    try {
      const res = await apiClient.getAdminBillingSummary();
      if (res && res.success && res.ledgerMetrics) {
        setBillingSummary(res.ledgerMetrics);
      } else {
        setBillingError(res?.error || 'Unable to load platform wallet metrics.');
      }
    } catch (err: any) {
      setBillingError(err?.message || 'Error loading platform wallet summary.');
    } finally {
      setBillingLoading(false);
    }
  };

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

  useEffect(() => {
    fetchBillingSummary();
  }, []);

  // Each dialog starts without the previous dialog's error
  useEffect(() => {
    setActionError(null);
  }, [statusActionTarget, deviceResetTarget, deleteTarget]);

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
    setActionError(null);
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
        setActionError(res?.error || 'Failed to update status.');
      }
    } catch (err: any) {
      setActionError(err?.message || 'Error modifying account status.');
    } finally {
      setSubmittingStatus(false);
    }
  };

  const handleDeviceReset = async () => {
    if (!deviceResetTarget) return;
    setSubmittingDeviceReset(true);
    setActionError(null);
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
        setActionError(res?.error || 'Failed to reset device binding.');
      }
    } catch (err: any) {
      setActionError(err?.message || 'Error resetting device.');
    } finally {
      setSubmittingDeviceReset(false);
    }
  };

  const handleDeleteUser = async () => {
    if (!deleteTarget) return;
    setSubmittingDelete(true);
    setActionError(null);
    try {
      const res = await apiClient.adminDeleteUser(deleteTarget.id);
      if (res && res.success) {
        setSuccessBanner(res.message || `Account deactivated for ${deleteTarget.name}.`);
        setDeleteTarget(null);
        fetchLearners();
      } else {
        setActionError(res?.error || 'Failed to delete user account.');
      }
    } catch (err: any) {
      setActionError(err?.message || 'Error deleting user account.');
    } finally {
      setSubmittingDelete(false);
    }
  };

  const handleOpenCreditAdjust = (target: {
    id: string;
    name: string;
    email: string;
    aiimsCredits: number;
  }) => {
    setCreditAdjustTarget(target);
    setCreditAdjustAmount('');
    setCreditAdjustReason('');
    setCreditAdjustConfirming(false);
    setCreditAdjustIdempotencyKey(null);
    setCreditAdjustError(null);
    adjustSubmitLockRef.current = false;
  };

  const handleCloseCreditAdjust = () => {
    if (submittingCreditAdjust) return;
    setCreditAdjustError(null);
    setCreditAdjustConfirming(false);
    setCreditAdjustIdempotencyKey(null);
    setCreditAdjustAmount('');
    setCreditAdjustReason('');
    setCreditAdjustTarget(null);
    adjustSubmitLockRef.current = false;
  };

  const creditAdjustValidation = creditAdjustTarget
    ? validateCreditAdjustmentInput(
        creditAdjustAmount,
        creditAdjustReason,
        creditAdjustTarget.aiimsCredits
      )
    : null;

  const handleRequestCreditAdjustConfirm = () => {
    if (!creditAdjustTarget || !creditAdjustValidation) return;
    setCreditAdjustError(null);

    if (!creditAdjustValidation.isValid || creditAdjustValidation.delta === null) {
      const msg =
        creditAdjustValidation.error ||
        'Enter a valid non-zero whole-number amount and a documented audit reason (at least 3 characters).';
      setCreditAdjustError(msg);
      return;
    }

    setCreditAdjustIdempotencyKey(createAdjustmentIdempotencyKey(creditAdjustTarget.id));
    setCreditAdjustConfirming(true);
  };

  const handleConfirmCreditAdjust = async () => {
    if (!creditAdjustTarget || !creditAdjustValidation) return;
    if (adjustSubmitLockRef.current || submittingCreditAdjust) return;

    if (!creditAdjustValidation.isValid || creditAdjustValidation.delta === null) {
      const msg =
        creditAdjustValidation.error ||
        'Enter a valid non-zero whole-number amount and a documented audit reason.';
      setCreditAdjustError(msg);
      setCreditAdjustConfirming(false);
      return;
    }

    const delta = creditAdjustValidation.delta;
    const trimmedReason = creditAdjustValidation.reason;
    const requestKey =
      creditAdjustIdempotencyKey || createAdjustmentIdempotencyKey(creditAdjustTarget.id);

    adjustSubmitLockRef.current = true;
    setSubmittingCreditAdjust(true);
    setCreditAdjustError(null);
    setErrorBanner(null);
    setSuccessBanner(null);

    try {
      const res = await apiClient.adminAdjustLearnerBalance({
        userId: creditAdjustTarget.id,
        amount: delta,
        reason: trimmedReason,
        category: 'ADMIN_ADJUSTMENT',
        idempotencyKey: requestKey,
      });
      if (res && res.success) {
        const signed = delta > 0 ? `+${delta}` : `${delta}`;
        setSuccessBanner(
          res.duplicate
            ? `Adjustment for ${creditAdjustTarget.name} was already applied. Current balance: ${res.newBalance ?? creditAdjustTarget.aiimsCredits} AC.`
            : `Adjusted ${creditAdjustTarget.name} (${signed} AC). New balance: ${res.newBalance ?? creditAdjustTarget.aiimsCredits + delta} AC.`
        );
        if (selectedLearner && selectedLearner.learner.id === creditAdjustTarget.id) {
          setSelectedLearner({
            ...selectedLearner,
            learner: {
              ...selectedLearner.learner,
              aiimsCredits:
                typeof res.newBalance === 'number'
                  ? res.newBalance
                  : selectedLearner.learner.aiimsCredits + (res.duplicate ? 0 : delta),
            },
          });
        }
        const refreshedTargetId = creditAdjustTarget.id;
        setCreditAdjustTarget(null);
        setCreditAdjustConfirming(false);
        setCreditAdjustIdempotencyKey(null);
        setCreditAdjustAmount('');
        setCreditAdjustReason('');
        setCreditAdjustError(null);
        fetchLearners();
        fetchBillingSummary();
        if (selectedLearner && selectedLearner.learner.id === refreshedTargetId) {
          handleOpenDetails(refreshedTargetId);
        }
      } else {
        const errMsg = res?.error || 'Failed to adjust learner credits.';
        setCreditAdjustError(errMsg);
        setErrorBanner(errMsg);
      }
    } catch (err: any) {
      const errMsg = err?.message || 'Error adjusting learner credits.';
      setCreditAdjustError(errMsg);
      setErrorBanner(errMsg);
    } finally {
      adjustSubmitLockRef.current = false;
      setSubmittingCreditAdjust(false);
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
            Users (Students)
          </h2>
          <p style={{ color: 'var(--text-secondary, #64748b)', fontSize: 13, margin: '4px 0 0' }}>
            Directory of registered Student accounts.
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Button
            onClick={() => {
              fetchLearners();
              fetchBillingSummary();
            }}
            variant="secondary"
            size="sm"
          >
            <RefreshCw
              size={14}
              style={{ marginRight: 6 }}
              className={loading ? 'animate-spin' : ''}
            />
            Refresh
          </Button>
        </div>
      </div>

      {/* Platform AI Wallet & Credit Ledger Summary */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
          gap: 12,
        }}
      >
        <Surface style={{ padding: 14, borderRadius: 12 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary, #64748b)' }}>
            CIRCULATING BALANCES
          </div>
          <div
            style={{
              fontSize: 20,
              fontWeight: 800,
              marginTop: 4,
              color: 'var(--aiims-primary, #6366f1)',
            }}
          >
            {billingLoading && !billingSummary
              ? 'Loading...'
              : billingError && !billingSummary
                ? '—'
                : `${(billingSummary?.circulatingCredits ?? 0).toLocaleString()} AC`}
          </div>
        </Surface>
        <Surface style={{ padding: 14, borderRadius: 12 }}>
          <div
            style={{
              fontSize: 11,
              fontWeight: 700,
              color: 'var(--aiims-token-mint-accent, #059669)',
            }}
          >
            TOTAL CREDIT REWARDS
          </div>
          <div
            style={{
              fontSize: 20,
              fontWeight: 800,
              marginTop: 4,
              color: 'var(--aiims-token-mint-accent, #059669)',
            }}
          >
            {billingLoading && !billingSummary
              ? 'Loading...'
              : billingError && !billingSummary
                ? '—'
                : `+${(billingSummary?.totalEarned ?? 0).toLocaleString()} AC`}
          </div>
        </Surface>
        <Surface style={{ padding: 14, borderRadius: 12 }}>
          <div
            style={{
              fontSize: 11,
              fontWeight: 700,
              color: 'var(--aiims-token-sunshine-accent, #d97706)',
            }}
          >
            TOTAL CREDITS USED
          </div>
          <div
            style={{
              fontSize: 20,
              fontWeight: 800,
              marginTop: 4,
              color: 'var(--aiims-token-sunshine-accent, #d97706)',
            }}
          >
            {billingLoading && !billingSummary
              ? 'Loading...'
              : billingError && !billingSummary
                ? '—'
                : `-${(billingSummary?.totalSpent ?? 0).toLocaleString()} AC`}
          </div>
        </Surface>
        <Surface style={{ padding: 14, borderRadius: 12 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary, #64748b)' }}>
            WALLET LEDGER ENTRIES
          </div>
          <div
            style={{
              fontSize: 20,
              fontWeight: 800,
              marginTop: 4,
              color: 'var(--text-primary, #0f172a)',
            }}
          >
            {billingLoading && !billingSummary
              ? 'Loading...'
              : billingError && !billingSummary
                ? '—'
                : (billingSummary?.totalLedgerEntries ?? 0).toLocaleString()}
          </div>
        </Surface>
      </div>
      {billingError && (
        <div style={{ fontSize: 12, color: 'var(--aiims-card-amber-text, #b45309)' }}>
          Wallet summary notice: {billingError}
        </div>
      )}
      {billingSummary && (
        <div
          style={{
            fontSize: 12,
            color: 'var(--text-secondary, #64748b)',
            marginTop: -8,
            marginBottom: 16,
            lineHeight: 1.5,
          }}
        >
          {/* Scope of each card, so the figures can be reconciled (BUG-019) */}
          Circulating balances = wallets of active learners. Rewards and usage = every ledger entry
          on the platform, all time. Net ledger (rewards − usage + refunds):{' '}
          {(
            billingSummary.netLedgerBalance ??
            billingSummary.totalEarned - billingSummary.totalSpent + billingSummary.totalRefunded
          ).toLocaleString()}{' '}
          AC, of which{' '}
          {(
            (billingSummary.netLedgerBalance ??
              billingSummary.totalEarned -
                billingSummary.totalSpent +
                billingSummary.totalRefunded) - billingSummary.circulatingCredits
          ).toLocaleString()}{' '}
          AC is outside active learner wallets (staff, deactivated or deleted accounts, and balances
          set without a ledger entry).
        </div>
      )}

      {/* Notifications / Alerts */}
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
            <AlertTriangle size={16} />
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
              aria-label="Search by learner name, email, or institution..."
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

          {/* User Type (Student only) */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span
              style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-secondary, #64748b)' }}
            >
              User Type:
            </span>
            <select
              aria-label="User Type"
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
              <option value="Student">Student</option>
              <option value="ALL">All Students</option>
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
            className="aiims-card-table"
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
                <th style={{ padding: '12px 16px' }}>User</th>
                <th style={{ padding: '12px 16px' }}>User Type &amp; Institution</th>
                <th style={{ padding: '12px 16px' }}>Diagnostic Status</th>
                <th style={{ padding: '12px 16px' }}>Device Binding</th>
                <th style={{ padding: '12px 16px' }}>Account Status</th>
                <th style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && learners.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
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
                    Loading users database...
                  </td>
                </tr>
              ) : learners.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    style={{
                      padding: 40,
                      textAlign: 'center',
                      color: 'var(--text-secondary, #64748b)',
                    }}
                  >
                    No users match the specified search or filter criteria.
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
                        <GraduationCap
                          size={14}
                          style={{ color: 'var(--aiims-token-sky-accent, #0284c7)' }}
                        />
                        <span style={{ fontWeight: 500 }}>
                          {learner.track === 'Entrepreneur'
                            ? 'Student'
                            : learner.track || 'Student'}
                        </span>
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

                    {/* Device Binding */}
                    <td style={{ padding: '14px 16px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Smartphone
                          size={14}
                          style={{
                            color:
                              learner.bindingStatus === 'BOUND'
                                ? 'var(--aiims-token-mint-accent, #10b981)'
                                : 'var(--aiims-text-muted, #94a3b8)',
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
                      {/* Wraps onto two rows instead of pushing past the table edge (BUG-038) */}
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'flex-end',
                          flexWrap: 'wrap',
                          gap: 6,
                          maxWidth: 200,
                          marginLeft: 'auto',
                        }}
                      >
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
                          onClick={() =>
                            handleOpenCreditAdjust({
                              id: learner.id,
                              name: learner.name,
                              email: learner.email,
                              aiimsCredits: learner.aiimsCredits,
                            })
                          }
                          variant="secondary"
                          size="sm"
                          title="Adjust AI Credits"
                        >
                          <Coins size={13} style={{ marginRight: 4 }} />
                          Credits
                        </Button>
                        <Button
                          onClick={() => setStatusActionTarget(learner)}
                          variant={learner.isActive ? 'secondary' : 'primary'}
                          size="sm"
                          title={learner.isActive ? 'Disable Account' : 'Activate Account'}
                          aria-label={learner.isActive ? 'Disable Account' : 'Activate Account'}
                        >
                          {learner.isActive ? <XCircle size={13} /> : <CheckCircle2 size={13} />}
                        </Button>
                        <Button
                          aria-label="Delete / Deactivate Account"
                          onClick={() => setDeleteTarget(learner)}
                          variant="danger"
                          size="sm"
                          title="Delete / Deactivate Account"
                        >
                          <Trash2 size={13} />
                        </Button>
                        <Button
                          aria-label="Reset Device Binding"
                          onClick={() => setDeviceResetTarget(learner)}
                          disabled={learner.bindingStatus !== 'BOUND'}
                          variant="secondary"
                          size="sm"
                          title={
                            learner.bindingStatus === 'BOUND'
                              ? 'Reset Device Binding'
                              : 'No device is bound to this account'
                          }
                        >
                          <RotateCcw size={13} />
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
        <ModalOverlay
          onClose={() => setSelectedLearner(null)}
          label={selectedLearner.learner.name}
          zIndex={1000}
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
                aria-label="Close"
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
                      background: 'rgba(99, 102, 241, 0.06)',
                      borderRadius: 6,
                    }}
                  >
                    <span style={{ color: 'var(--text-secondary, #64748b)' }}>
                      AI Wallet Balance:
                    </span>
                    <span style={{ fontWeight: 800, color: 'var(--aiims-primary, #4f46e5)' }}>
                      {(selectedLearner.learner.aiimsCredits ?? 0).toLocaleString()} AC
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
                    <span style={{ color: 'var(--text-secondary, #64748b)' }}>
                      Registration Date:
                    </span>
                    <span>{formatDate(selectedLearner.learner.createdAt)}</span>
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
                    Object.entries(selectedLearner.learner.assessmentData.scores)
                      .sort(
                        ([a], [b]) =>
                          (LEGACY_SCORE_ORDER.indexOf(a) + 1 || 99) -
                          (LEGACY_SCORE_ORDER.indexOf(b) + 1 || 99)
                      )
                      .map(([key, val]: any) => (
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
                              {LEGACY_SCORE_LABELS[key] || key.replace(/([A-Z])/g, ' $1')}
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
                      ))
                  ) : (
                    <div style={{ color: 'var(--text-secondary, #64748b)' }}>
                      No diagnostic scores recorded.
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Challenge Attempts & Submission Activity */}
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
                  Recent Submissions ({selectedLearner.activity?.recentSubmissions?.length || 0})
                </h4>
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                    maxHeight: 180,
                    overflowY: 'auto',
                  }}
                >
                  {selectedLearner.activity?.recentSubmissions?.length > 0 ? (
                    selectedLearner.activity.recentSubmissions.map((sub: any) => (
                      <div
                        key={sub.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '8px 10px',
                          background: 'rgba(0,0,0,0.02)',
                          borderRadius: 6,
                          fontSize: 12,
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 600, color: 'var(--text-primary, #0f172a)' }}>
                            {sub.taskTitle || sub.taskId}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--text-secondary, #64748b)' }}>
                            {formatDate(sub.submittedAt)} •{' '}
                            {REVIEW_STAGE_LABEL[getReviewStage(sub.status)]}
                          </div>
                        </div>
                        {typeof sub.score === 'number' && sub.score > 0 && (
                          <span
                            style={{
                              fontWeight: 700,
                              color: 'var(--aiims-token-mint-accent, #059669)',
                            }}
                          >
                            {sub.score}/100
                          </span>
                        )}
                      </div>
                    ))
                  ) : (
                    <div style={{ fontSize: 12, color: 'var(--text-secondary, #64748b)' }}>
                      No prompt submissions recorded yet.
                    </div>
                  )}
                </div>

                {/* Challenge Attempts */}
                <h5
                  style={{
                    fontSize: 12,
                    fontWeight: 600,
                    color: 'var(--text-secondary, #64748b)',
                    marginTop: 16,
                    marginBottom: 8,
                  }}
                >
                  Challenge Attempts ({selectedLearner.activity?.recentAttempts?.length || 0})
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
                            color: att.pendingReview
                              ? 'var(--text-secondary, #64748b)'
                              : att.score >= 80
                                ? 'var(--aiims-token-mint-accent, #10b981)'
                                : 'var(--aiims-token-sunshine-accent, #f59e0b)',
                            fontWeight: 700,
                          }}
                        >
                          {att.pendingReview
                            ? `Awaiting review · AI pre-check ${att.score}%`
                            : `Score: ${att.score}%`}
                        </span>
                      </div>
                      <div
                        style={{
                          fontSize: 11,
                          color: 'var(--text-secondary, #64748b)',
                          marginTop: 2,
                        }}
                      >
                        {formatDateTime(att.submittedAt)}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Wallet Transaction History */}
                <h5
                  style={{
                    fontSize: 12,
                    fontWeight: 600,
                    color: 'var(--text-secondary, #64748b)',
                    marginTop: 16,
                    marginBottom: 8,
                    textTransform: 'uppercase',
                  }}
                >
                  Wallet Transaction History ({selectedLearner.activity?.recentLedger?.length || 0})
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
                    selectedLearner.activity.recentLedger.map((tx: any) => {
                      const isDebit = tx.type === 'SPEND';
                      return (
                        <div
                          key={tx.id}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 10,
                            padding: '8px 10px',
                            background: 'rgba(0,0,0,0.02)',
                            borderRadius: 6,
                            fontSize: 12,
                          }}
                        >
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div
                              style={{
                                fontWeight: 600,
                                color: 'var(--text-primary, #0f172a)',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {tx.reason || 'Wallet transaction'}
                            </div>
                            <div style={{ fontSize: 11, color: 'var(--text-secondary, #64748b)' }}>
                              {tx.type} • {tx.balanceBefore} → {tx.balanceAfter} AC •{' '}
                              {tx.status || 'COMPLETED'} • {formatDate(tx.createdAt)}
                            </div>
                          </div>
                          <span
                            style={{
                              fontWeight: 700,
                              whiteSpace: 'nowrap',
                              color: isDebit
                                ? 'var(--aiims-token-sunshine-accent, #d97706)'
                                : 'var(--aiims-token-mint-accent, #059669)',
                            }}
                          >
                            {tx.amount === 0
                              ? '0 AC'
                              : `${isDebit ? '-' : '+'}${Math.abs(tx.amount)} AC`}
                          </span>
                        </div>
                      );
                    })
                  ) : (
                    <div style={{ fontSize: 12, color: 'var(--text-secondary, #64748b)' }}>
                      No wallet transactions recorded yet.
                    </div>
                  )}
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
              <Button
                onClick={() =>
                  handleOpenCreditAdjust({
                    id: selectedLearner.learner.id,
                    name: selectedLearner.learner.name,
                    email: selectedLearner.learner.email,
                    aiimsCredits: selectedLearner.learner.aiimsCredits,
                  })
                }
                variant="primary"
              >
                <Coins size={14} style={{ marginRight: 6 }} />
                Adjust Credits
              </Button>
              <Button onClick={() => setSelectedLearner(null)} variant="secondary">
                Close
              </Button>
            </div>
          </Surface>
        </ModalOverlay>
      )}

      {/* Delete Account Confirmation Modal */}
      {deleteTarget && (
        <ModalOverlay
          onClose={() => setDeleteTarget(null)}
          label="Confirm Account Deletion"
          busy={submittingDelete}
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
              Confirm Account Deletion
            </h3>
            <p style={{ fontSize: 13, color: 'var(--text-secondary, #64748b)', marginBottom: 18 }}>
              Are you sure you want to deactivate <strong>{deleteTarget.name}</strong> (
              {deleteTarget.email}) and revoke all active sessions? Existing prompt submissions and
              assignments remain preserved.
            </p>
            <InlineAlert message={actionError} style={{ marginBottom: 14 }} />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <Button
                onClick={() => setDeleteTarget(null)}
                disabled={submittingDelete}
                variant="secondary"
                size="sm"
              >
                Cancel
              </Button>
              <Button
                onClick={handleDeleteUser}
                disabled={submittingDelete}
                variant="danger"
                size="sm"
              >
                {submittingDelete ? 'Deleting...' : 'Confirm Delete'}
              </Button>
            </div>
          </Surface>
        </ModalOverlay>
      )}

      {/* Account Status Confirmation Modal */}
      {statusActionTarget && (
        <ModalOverlay
          onClose={() => setStatusActionTarget(null)}
          label={statusActionTarget.isActive ? 'Deactivate Account' : 'Activate Account'}
          busy={submittingStatus}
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
              <label
                htmlFor="admin-learners-view-field-1"
                style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
              >
                Reason (Optional):
              </label>
              <input
                id="admin-learners-view-field-1"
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

            <InlineAlert message={actionError} style={{ marginBottom: 14 }} />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <Button
                onClick={() => setStatusActionTarget(null)}
                disabled={submittingStatus}
                variant="secondary"
                size="sm"
              >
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
        </ModalOverlay>
      )}

      {/* Device Reset Confirmation Modal */}
      {deviceResetTarget && (
        <ModalOverlay
          onClose={() => setDeviceResetTarget(null)}
          label="Reset Device Binding"
          busy={submittingDeviceReset}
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
              <label
                htmlFor="admin-learners-view-field-2"
                style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
              >
                Reason for Reset:
              </label>
              <input
                id="admin-learners-view-field-2"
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

            <InlineAlert message={actionError} style={{ marginBottom: 14 }} />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <Button
                onClick={() => setDeviceResetTarget(null)}
                disabled={submittingDeviceReset}
                variant="secondary"
                size="sm"
              >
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
        </ModalOverlay>
      )}

      {/* Admin Credit Adjustment Modal */}
      {creditAdjustTarget && (
        <ModalOverlay
          onClose={handleCloseCreditAdjust}
          label="Adjust Learner AI Credits"
          busy={submittingCreditAdjust}
        >
          <Surface padding="lg" style={{ width: '100%', maxWidth: 460, borderRadius: 16 }}>
            {!creditAdjustConfirming ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleRequestCreditAdjustConfirm();
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                  <Coins size={20} style={{ color: 'var(--aiims-primary, #6366f1)' }} />
                  <h3
                    style={{
                      margin: 0,
                      fontSize: 18,
                      fontWeight: 700,
                      color: 'var(--text-primary, #0f172a)',
                    }}
                  >
                    Adjust Learner AI Credits
                  </h3>
                </div>
                <p
                  style={{
                    margin: '0 0 16px',
                    fontSize: 13,
                    color: 'var(--text-secondary, #475569)',
                    lineHeight: 1.5,
                  }}
                >
                  Record an auditable wallet adjustment for{' '}
                  <strong>{creditAdjustTarget.name}</strong> ({creditAdjustTarget.email}). Current
                  balance: <strong>{creditAdjustTarget.aiimsCredits} AC</strong>.
                </p>

                {(creditAdjustError || creditAdjustValidation?.error) && (
                  <div
                    style={{
                      marginBottom: 12,
                      padding: '10px 12px',
                      borderRadius: 8,
                      background: 'var(--aiims-card-rose-bg, #fee2e2)',
                      border: '1px solid var(--aiims-card-rose-border, #fecaca)',
                      color: 'var(--aiims-card-rose-text, #991b1b)',
                      fontSize: 12.5,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <AlertTriangle size={15} />
                    <span>{creditAdjustError || creditAdjustValidation?.error}</span>
                  </div>
                )}

                <div
                  style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 18 }}
                >
                  <div>
                    <label
                      htmlFor="admin-credit-amount"
                      style={{
                        display: 'block',
                        fontSize: 12,
                        fontWeight: 600,
                        marginBottom: 6,
                        color: 'var(--text-secondary, #475569)',
                      }}
                    >
                      Credit Delta (AC) — positive adds, negative deducts
                    </label>
                    <input
                      id="admin-credit-amount"
                      type="number"
                      step={1}
                      value={creditAdjustAmount}
                      placeholder="Enter non-zero amount (e.g. 50 or -100)"
                      onChange={(e) => {
                        setCreditAdjustError(null);
                        setCreditAdjustConfirming(false);
                        setCreditAdjustIdempotencyKey(null);
                        setCreditAdjustAmount(e.target.value);
                      }}
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        padding: '9px 12px',
                        borderRadius: 8,
                        border: '1px solid var(--border-color, #cbd5e1)',
                        backgroundColor: 'var(--surface-primary, #ffffff)',
                        color: 'var(--text-primary, #0f172a)',
                        fontSize: 14,
                      }}
                    />
                    {creditAdjustValidation &&
                      creditAdjustValidation.delta !== null &&
                      creditAdjustValidation.delta !== 0 &&
                      creditAdjustValidation.resultingBalance !== null && (
                        <div
                          style={{
                            marginTop: 6,
                            fontSize: 12,
                            color:
                              creditAdjustValidation.resultingBalance < 0
                                ? 'var(--aiims-card-rose-text, #b91c1c)'
                                : 'var(--text-secondary, #475569)',
                          }}
                        >
                          Resulting balance preview:{' '}
                          <strong>{creditAdjustValidation.resultingBalance} AC</strong>
                        </div>
                      )}
                  </div>

                  <div>
                    <label
                      htmlFor="admin-credit-reason"
                      style={{
                        display: 'block',
                        fontSize: 12,
                        fontWeight: 600,
                        marginBottom: 6,
                        color: 'var(--text-secondary, #475569)',
                      }}
                    >
                      Audit Reason
                    </label>
                    <input
                      id="admin-credit-reason"
                      type="text"
                      value={creditAdjustReason}
                      onChange={(e) => {
                        setCreditAdjustError(null);
                        setCreditAdjustConfirming(false);
                        setCreditAdjustIdempotencyKey(null);
                        setCreditAdjustReason(e.target.value);
                      }}
                      placeholder="Enter documented audit reason (min 3 characters)"
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        padding: '9px 12px',
                        borderRadius: 8,
                        border: '1px solid var(--border-color, #cbd5e1)',
                        backgroundColor: 'var(--surface-primary, #ffffff)',
                        color: 'var(--text-primary, #0f172a)',
                        fontSize: 14,
                      }}
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                  <Button
                    type="button"
                    onClick={handleCloseCreditAdjust}
                    disabled={submittingCreditAdjust}
                    variant="secondary"
                    size="sm"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    disabled={!creditAdjustValidation?.isValid || submittingCreditAdjust}
                    variant="primary"
                    size="sm"
                  >
                    Apply Adjustment
                  </Button>
                </div>
              </form>
            ) : (
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                  <AlertTriangle
                    size={20}
                    style={{ color: 'var(--aiims-token-sunshine-accent, #d97706)' }}
                  />
                  <h3
                    style={{
                      margin: 0,
                      fontSize: 18,
                      fontWeight: 700,
                      color: 'var(--text-primary, #0f172a)',
                    }}
                  >
                    Confirm Credit Adjustment
                  </h3>
                </div>
                <p
                  style={{
                    margin: '0 0 14px',
                    fontSize: 13,
                    color: 'var(--text-secondary, #475569)',
                    lineHeight: 1.5,
                  }}
                >
                  Review the ledger details below before recording this transaction.
                </p>

                {creditAdjustError && (
                  <div
                    style={{
                      marginBottom: 12,
                      padding: '10px 12px',
                      borderRadius: 8,
                      background: 'var(--aiims-card-rose-bg, #fee2e2)',
                      border: '1px solid var(--aiims-card-rose-border, #fecaca)',
                      color: 'var(--aiims-card-rose-text, #991b1b)',
                      fontSize: 12.5,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <AlertTriangle size={15} />
                    <span>{creditAdjustError}</span>
                  </div>
                )}

                <div
                  style={{
                    borderRadius: 10,
                    border: '1px solid var(--border-color, #cbd5e1)',
                    backgroundColor: 'var(--surface-secondary, #f8fafc)',
                    padding: '12px 14px',
                    marginBottom: 18,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    fontSize: 13,
                    color: 'var(--text-primary, #0f172a)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                    <span style={{ color: 'var(--text-secondary, #475569)' }}>Learner</span>
                    <strong style={{ textAlign: 'right' }}>
                      {creditAdjustTarget.name} ({creditAdjustTarget.email})
                    </strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                    <span style={{ color: 'var(--text-secondary, #475569)' }}>Adjustment Type</span>
                    <strong>
                      {creditAdjustValidation?.adjustmentType === 'CREDIT'
                        ? 'Credit Addition (+AC)'
                        : 'Credit Deduction (-AC)'}
                    </strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                    <span style={{ color: 'var(--text-secondary, #475569)' }}>Amount</span>
                    <strong
                      style={{
                        color:
                          (creditAdjustValidation?.delta ?? 0) > 0
                            ? 'var(--aiims-card-mint-text, #15803d)'
                            : 'var(--aiims-card-amber-text, #b45309)',
                      }}
                    >
                      {(creditAdjustValidation?.delta ?? 0) > 0
                        ? `+${creditAdjustValidation?.delta}`
                        : creditAdjustValidation?.delta}{' '}
                      AC
                    </strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                    <span style={{ color: 'var(--text-secondary, #475569)' }}>Current Balance</span>
                    <strong>{creditAdjustTarget.aiimsCredits} AC</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                    <span style={{ color: 'var(--text-secondary, #475569)' }}>
                      Resulting Balance
                    </span>
                    <strong>{creditAdjustValidation?.resultingBalance} AC</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                    <span style={{ color: 'var(--text-secondary, #475569)' }}>Audit Reason</span>
                    <span style={{ textAlign: 'right', wordBreak: 'break-word' }}>
                      {creditAdjustValidation?.reason}
                    </span>
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                  <Button
                    type="button"
                    onClick={() => {
                      setCreditAdjustError(null);
                      setCreditAdjustConfirming(false);
                      setCreditAdjustIdempotencyKey(null);
                    }}
                    disabled={submittingCreditAdjust}
                    variant="secondary"
                    size="sm"
                  >
                    Back
                  </Button>
                  <Button
                    type="button"
                    onClick={() => void handleConfirmCreditAdjust()}
                    disabled={submittingCreditAdjust}
                    variant="primary"
                    size="sm"
                  >
                    {submittingCreditAdjust ? 'Applying...' : 'Confirm Adjustment'}
                  </Button>
                </div>
              </div>
            )}
          </Surface>
        </ModalOverlay>
      )}
    </div>
  );
};
