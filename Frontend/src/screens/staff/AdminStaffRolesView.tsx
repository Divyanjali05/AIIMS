import React, { useState, useEffect, useRef } from 'react';
import {
  Shield,
  UserPlus,
  RefreshCw,
  CheckCircle2,
  XCircle,
  AlertCircle,
  X,
  LogOut,
  Trash2,
  Mail,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { ModalOverlay } from '../../components/common/ModalOverlay';
import { InlineAlert } from '../../components/common/InlineAlert';
import { formatDate } from '../../utils/formatDate';

export interface StaffItem {
  id: string;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
  mustChangePassword?: boolean;
  createdAt: string;
  updatedAt: string;
}

const MAX_NAME_LENGTH = 100;

export const AdminStaffRolesView: React.FC = () => {
  const [staff, setStaff] = useState<StaffItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);

  // Invite Evaluator Modal State (no password or raw token ever shown to Admin)
  const [showCreateModal, setShowCreateModal] = useState<boolean>(false);
  const [name, setName] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const submitLockRef = useRef(false);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [createdResult, setCreatedResult] = useState<{
    evaluatorId?: string;
    evaluatorEmail?: string;
    emailSent?: boolean;
    emailError?: string;
    expiresIn?: string;
  } | null>(null);

  // Action states
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StaffItem | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);

  const fetchStaff = async () => {
    setLoading(true);
    setErrorBanner(null);
    try {
      const res = await apiClient.adminListStaff();
      if (res && res.success) {
        setStaff(res.staff || []);
      } else {
        setErrorBanner(res?.error || 'Failed to fetch staff directory.');
      }
    } catch (err: any) {
      setErrorBanner(err?.message || 'Error communicating with security server.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStaff();
  }, []);

  const isPrimarySuperAdmin = (member: StaffItem) =>
    member.email.toLowerCase() === 'admin@aiims.education';

  const handleCreateEvaluator = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current) return;
    if (!name.trim() || !email.trim()) {
      setFormError('Name and email are required.');
      return;
    }

    submitLockRef.current = true;
    setSubmitting(true);
    setFormError(null);
    setErrorBanner(null);
    setSuccessBanner(null);

    try {
      const res = await apiClient.adminCreateStaff({
        name: name.trim(),
        email: email.trim(),
        role: 'evaluator',
      });

      if (res && res.success) {
        setCreatedResult({
          evaluatorId: res.staff?.id,
          evaluatorEmail: res.staff?.email || email.trim(),
          emailSent: Boolean(res.emailSent),
          emailError: res.emailError,
          expiresIn: '48 hours',
        });
        if (res.emailSent) {
          setSuccessBanner(res.message || `Evaluator '${name}' invited via email.`);
        } else {
          setErrorBanner(
            res.emailError
              ? `Account created, but email delivery failed: ${res.emailError.replace(/\.$/, '')}.`
              : 'Account created, but activation email delivery failed.'
          );
        }
        setName('');
        setEmail('');
        fetchStaff();
      } else {
        setFormError(res?.error || 'Failed to invite evaluator.');
      }
    } catch (err: any) {
      setFormError(err?.message || 'Error creating evaluator.');
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  const handleResendInvite = async (member: StaffItem) => {
    setResendingId(member.id);
    setErrorBanner(null);
    setSuccessBanner(null);
    try {
      const res = await apiClient.resendEvaluatorInvite(member.id);
      if (res && res.success && res.emailSent) {
        setSuccessBanner(res.message || `Activation email re-sent to ${member.email}.`);
        if (createdResult?.evaluatorId === member.id) {
          setCreatedResult({
            ...createdResult,
            emailSent: true,
            emailError: undefined,
          });
        }
      } else {
        const errMsg = res?.emailError || res?.error || 'SMTP email delivery failed.';
        setErrorBanner(`Failed to deliver activation email to ${member.email}: ${errMsg}`);
        if (createdResult?.evaluatorId === member.id) {
          setCreatedResult({
            ...createdResult,
            emailSent: false,
            emailError: errMsg,
          });
        }
      }
    } catch (err: any) {
      setErrorBanner(err?.message || 'Failed to resend activation email.');
    } finally {
      setResendingId(null);
    }
  };

  const handleToggleStatus = async (item: StaffItem) => {
    try {
      const newStatus = !item.isActive;
      const res = await apiClient.adminUpdateStaffStatus(item.id, newStatus);
      if (res && res.success) {
        setSuccessBanner(res.message || 'Status updated successfully.');
        fetchStaff();
      } else {
        setErrorBanner(res?.error || 'Failed to update status.');
      }
    } catch (err: any) {
      setErrorBanner(err?.message || 'Error modifying account status.');
    }
  };

  const handleRevokeSessions = async (member: StaffItem) => {
    if (
      !window.confirm(
        `Revoke all active sessions for ${member.name}? They will be immediately signed out.`
      )
    ) {
      return;
    }

    setRevokingId(member.id);
    setErrorBanner(null);
    try {
      const res = await apiClient.adminRevokeStaffSessions(member.id);
      if (res && res.success) {
        setSuccessBanner(res.message || `All active sessions revoked for ${member.name}.`);
      } else {
        setErrorBanner(res?.error || 'Failed to revoke active sessions.');
      }
    } catch (err: any) {
      setErrorBanner(err?.message || 'Error revoking sessions.');
    } finally {
      setRevokingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await apiClient.adminDeleteUser(deleteTarget.id);
      if (res && res.success) {
        setSuccessBanner(res.message || `Account deactivated for ${deleteTarget.name}.`);
        setDeleteTarget(null);
        fetchStaff();
      } else {
        setDeleteError(res?.error || 'Failed to deactivate account.');
      }
    } catch (err: any) {
      setDeleteError(err?.message || 'Error deleting account.');
    } finally {
      setDeleting(false);
    }
  };

  // Visible rows exclude the single primary Super Admin account from routine editable rows
  const visibleStaff = staff.filter((m) => !isPrimarySuperAdmin(m));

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
            Role Structure &amp; Access Control (RBAC)
          </h2>
          <p style={{ color: 'var(--text-secondary, #64748b)', fontSize: 13, margin: '4px 0 0' }}>
            AIIMS enforces strictly three system roles: Admin (single Super Admin), Evaluator, and
            User (Student).
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button onClick={fetchStaff} variant="secondary" size="sm">
            <RefreshCw
              size={14}
              style={{ marginRight: 6 }}
              className={loading ? 'animate-spin' : ''}
            />
            Refresh
          </Button>
          <Button
            onClick={() => {
              setShowCreateModal(true);
              setCreatedResult(null);
              setFormError(null);
            }}
            variant="primary"
            size="sm"
          >
            <UserPlus size={14} style={{ marginRight: 6 }} />
            Invite Evaluator
          </Button>
        </div>
      </div>

      {/* Strict 3-Role Overview Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
          gap: 14,
        }}
      >
        <Surface style={{ padding: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            <Shield size={16} color="var(--aiims-purple, #6366f1)" />
            <strong style={{ fontSize: 14 }}>1. Admin (Super Admin)</strong>
          </div>
          <p style={{ fontSize: 12, color: 'var(--text-secondary, #64748b)', margin: 0 }}>
            Single platform administration account. Manages users, evaluators, assignments, AI
            tools, and monitoring. Cannot evaluate submissions.
          </p>
        </Surface>

        <Surface style={{ padding: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            <CheckCircle2 size={16} color="var(--aiims-token-sky-accent, #0284c7)" />
            <strong style={{ fontSize: 14 }}>2. Evaluator</strong>
          </div>
          <p style={{ fontSize: 12, color: 'var(--text-secondary, #64748b)', margin: 0 }}>
            Staff evaluation role. Reviews learner prompt submissions, assigns 0–100 scores, and
            writes feedback.
          </p>
        </Surface>

        <Surface style={{ padding: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            <Mail size={16} color="var(--aiims-token-mint-accent, #059669)" />
            <strong style={{ fontSize: 14 }}>3. User (Student)</strong>
          </div>
          <p style={{ fontSize: 12, color: 'var(--text-secondary, #64748b)', margin: 0 }}>
            Student learner accounts. Completes diagnostics, assignments, Clarity/Focus tasks, and
            prompt submissions.
          </p>
        </Surface>
      </div>

      {/* Banners */}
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

      {/* Staff Table */}
      <Surface style={{ padding: 0, overflow: 'hidden' }}>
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
                <th style={{ padding: '12px 16px' }}>Name &amp; Email</th>
                <th style={{ padding: '12px 16px' }}>Role</th>
                <th style={{ padding: '12px 16px' }}>Access Scope</th>
                <th style={{ padding: '12px 16px' }}>Status</th>
                <th style={{ padding: '12px 16px' }}>Created</th>
                <th style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && visibleStaff.length === 0 ? (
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
                    Loading evaluator &amp; staff directory...
                  </td>
                </tr>
              ) : visibleStaff.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    style={{
                      padding: 36,
                      textAlign: 'center',
                      color: 'var(--text-secondary, #64748b)',
                    }}
                  >
                    No evaluator accounts registered yet.
                  </td>
                </tr>
              ) : (
                visibleStaff.map((member) => (
                  <tr
                    key={member.id}
                    style={{ borderBottom: '1px solid var(--border-color, #e2e8f0)' }}
                  >
                    <td style={{ padding: '14px 16px', maxWidth: 260, overflowWrap: 'anywhere' }}>
                      <div
                        title={member.name}
                        style={{
                          fontWeight: 600,
                          color: 'var(--text-primary, #0f172a)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {member.name}
                      </div>
                      <div
                        style={{
                          fontSize: 12,
                          color: 'var(--text-secondary, #64748b)',
                          marginTop: 2,
                        }}
                      >
                        {member.email}
                      </div>
                    </td>

                    <td style={{ padding: '14px 16px' }}>
                      <Badge variant={member.role === 'admin' ? 'primary' : 'neutral'}>
                        {member.role === 'admin' ? 'Admin' : 'Evaluator'}
                      </Badge>
                    </td>

                    <td
                      style={{
                        padding: '14px 16px',
                        fontSize: 12,
                        color: 'var(--text-secondary, #64748b)',
                      }}
                    >
                      {member.role === 'admin'
                        ? 'Platform Administration (No Evaluation)'
                        : 'Learner Submission Evaluation & Scoring'}
                    </td>

                    <td style={{ padding: '14px 16px' }}>
                      <Badge
                        variant={
                          !member.isActive
                            ? 'coral'
                            : member.mustChangePassword
                              ? 'warning'
                              : 'success'
                        }
                      >
                        {!member.isActive
                          ? 'Disabled'
                          : member.mustChangePassword
                            ? 'Pending Activation'
                            : 'Active'}
                      </Badge>
                    </td>

                    <td
                      style={{
                        padding: '14px 16px',
                        fontSize: 12,
                        color: 'var(--text-secondary, #64748b)',
                      }}
                    >
                      {formatDate(member.createdAt)}
                    </td>

                    <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                        {member.role === 'evaluator' &&
                          member.isActive &&
                          member.mustChangePassword && (
                            <Button
                              onClick={() => handleResendInvite(member)}
                              variant="secondary"
                              size="sm"
                              title="Resend Activation Email"
                              disabled={resendingId === member.id}
                            >
                              <Mail size={13} style={{ marginRight: 4 }} />
                              {resendingId === member.id ? 'Sending...' : 'Resend Invite'}
                            </Button>
                          )}
                        <Button
                          onClick={() => handleRevokeSessions(member)}
                          variant="secondary"
                          size="sm"
                          title="Revoke Active Sessions"
                          disabled={revokingId === member.id}
                        >
                          <LogOut size={13} style={{ marginRight: 4 }} />
                          {revokingId === member.id ? 'Revoking...' : 'Revoke'}
                        </Button>
                        <Button
                          onClick={() => handleToggleStatus(member)}
                          variant={member.isActive ? 'secondary' : 'primary'}
                          size="sm"
                          title={member.isActive ? 'Disable' : 'Activate'}
                          aria-label={`${member.isActive ? 'Disable' : 'Activate'} ${member.name}`}
                        >
                          {member.isActive ? <XCircle size={13} /> : <CheckCircle2 size={13} />}
                        </Button>
                        <Button
                          aria-label="Remove / Deactivate Account"
                          onClick={() => {
                            setDeleteError(null);
                            setDeleteTarget(member);
                          }}
                          variant="danger"
                          size="sm"
                          title="Remove / Deactivate Account"
                        >
                          <Trash2 size={13} />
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

      {/* Invite Evaluator Modal (Email Invitation Link, Zero Plaintext Passwords) */}
      {showCreateModal && (
        <ModalOverlay
          onClose={() => setShowCreateModal(false)}
          label="Invite Evaluator Account"
          busy={submitting}
        >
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
                Invite Evaluator Account
              </h3>
              <button
                aria-label="Close"
                onClick={() => setShowCreateModal(false)}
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

            {createdResult ? (
              <div
                style={{
                  padding: 16,
                  background: createdResult.emailSent
                    ? 'var(--aiims-card-mint-bg, #ecfdf5)'
                    : 'var(--aiims-card-rose-bg, #fef2f2)',
                  borderRadius: 8,
                  border: createdResult.emailSent
                    ? '1px solid var(--aiims-card-mint-border, #bbf7d0)'
                    : '1px solid var(--aiims-card-rose-border, #fecaca)',
                  color: createdResult.emailSent
                    ? 'var(--aiims-card-mint-text, #065f46)'
                    : 'var(--aiims-card-rose-text, #991b1b)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                }}
              >
                <div
                  style={{
                    fontWeight: 700,
                    fontSize: 15,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  {createdResult.emailSent ? (
                    <>
                      <CheckCircle2 size={18} /> Evaluator Account Created &amp; Invited
                    </>
                  ) : (
                    <>
                      <AlertCircle size={18} /> Evaluator Created — Email Delivery Failed
                    </>
                  )}
                </div>
                <p style={{ fontSize: 13, margin: 0 }}>
                  {createdResult.emailSent
                    ? `An activation link (${createdResult.expiresIn || '48 hours'} validity) has been sent to ${createdResult.evaluatorEmail}. Passwords are never shown in Admin UI.`
                    : `Could not deliver activation email to ${createdResult.evaluatorEmail}: ${(createdResult.emailError || 'Email service failed').replace(/\.$/, '')}. Fix SMTP configuration and click Resend Activation Email.`}
                </p>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
                  {!createdResult.emailSent && createdResult.evaluatorId && (
                    <Button
                      onClick={() =>
                        handleResendInvite({
                          id: createdResult.evaluatorId!,
                          name: '',
                          email: createdResult.evaluatorEmail || '',
                          role: 'evaluator',
                          isActive: true,
                          createdAt: '',
                          updatedAt: '',
                        })
                      }
                      variant="secondary"
                      size="sm"
                      disabled={resendingId === createdResult.evaluatorId}
                    >
                      <Mail size={13} style={{ marginRight: 5 }} />
                      {resendingId === createdResult.evaluatorId
                        ? 'Resending...'
                        : 'Resend Activation Email'}
                    </Button>
                  )}
                  <Button onClick={() => setShowCreateModal(false)} variant="primary" size="sm">
                    Done
                  </Button>
                </div>
              </div>
            ) : (
              <form
                onSubmit={handleCreateEvaluator}
                onChange={() => setFormError(null)}
                style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
              >
                <InlineAlert message={formError} />
                <div>
                  <label
                    htmlFor="admin-staff-roles-view-field-1"
                    style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                  >
                    Full Name *
                  </label>
                  <input
                    id="admin-staff-roles-view-field-1"
                    type="text"
                    required
                    maxLength={MAX_NAME_LENGTH}
                    placeholder="e.g. Dr. Jane Smith"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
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
                    htmlFor="admin-staff-roles-view-field-2"
                    style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                  >
                    Official Email *
                  </label>
                  <input
                    id="admin-staff-roles-view-field-2"
                    type="email"
                    required
                    placeholder="e.g. jane.smith@aiims.edu"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 12px',
                      borderRadius: 6,
                      border: '1px solid var(--border-color, #e2e8f0)',
                      fontSize: 13,
                    }}
                  />
                </div>

                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: 8,
                    background: 'rgba(99, 102, 241, 0.06)',
                    fontSize: 12,
                    color: 'var(--text-secondary, #475569)',
                  }}
                >
                  Role assigned: <strong>Evaluator</strong>. An email activation link will be sent
                  so the evaluator sets their own password securely.
                </div>

                <div
                  style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 12 }}
                >
                  <Button
                    onClick={() => setShowCreateModal(false)}
                    disabled={submitting}
                    type="button"
                    variant="secondary"
                    size="sm"
                  >
                    Cancel
                  </Button>
                  {/* Spaces alone are not a name or an email */}
                  <Button
                    type="submit"
                    disabled={submitting || !name.trim() || !email.trim()}
                    variant="primary"
                    size="sm"
                  >
                    {submitting ? 'Inviting...' : 'Send Activation Invite'}
                  </Button>
                </div>
              </form>
            )}
          </Surface>
        </ModalOverlay>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <ModalOverlay
          onClose={() => setDeleteTarget(null)}
          label="Confirm Account Removal"
          busy={deleting}
        >
          <Surface style={{ width: '100%', maxWidth: 420, borderRadius: 12, padding: 24 }}>
            <h3 style={{ fontSize: 18, fontWeight: 700, margin: '0 0 8px' }}>
              Confirm Account Removal
            </h3>
            <p style={{ fontSize: 13, color: 'var(--text-secondary, #64748b)', marginBottom: 18 }}>
              Are you sure you want to deactivate <strong>{deleteTarget.name}</strong> (
              {deleteTarget.email}) and revoke all active sessions? Historical evaluation records
              will be preserved.
            </p>
            <InlineAlert message={deleteError} style={{ marginBottom: 14 }} />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <Button
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                variant="secondary"
                size="sm"
              >
                Cancel
              </Button>
              <Button onClick={handleConfirmDelete} disabled={deleting} variant="danger" size="sm">
                {deleting ? 'Deactivating...' : 'Confirm Remove'}
              </Button>
            </div>
          </Surface>
        </ModalOverlay>
      )}
    </div>
  );
};
