import React, { useState, useEffect } from 'react';
import {
  Shield,
  UserPlus,
  RefreshCw,
  Edit2,
  CheckCircle2,
  XCircle,
  AlertCircle,
  X,
  Key,
  Lock,
  UserCheck,
  LogOut,
  Copy,
  Check,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';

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

export const AdminStaffRolesView: React.FC = () => {
  const [staff, setStaff] = useState<StaffItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);

  // Create Staff Modal State
  const [showCreateModal, setShowCreateModal] = useState<boolean>(false);
  const [name, setName] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [role, setRole] = useState<string>('admin');
  const [password, setPassword] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [createdResult, setCreatedResult] = useState<{
    tempPassword?: string;
    inviteToken?: string;
    inviteUrl?: string;
    expiresIn?: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Edit Role Modal State
  const [editingTarget, setEditingTarget] = useState<StaffItem | null>(null);
  const [targetRole, setTargetRole] = useState<string>('admin');
  const [submittingRole, setSubmittingRole] = useState<boolean>(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);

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

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) {
      setErrorBanner('Name and email are required.');
      return;
    }

    setSubmitting(true);
    setErrorBanner(null);

    try {
      const res = await apiClient.adminCreateStaff({
        name: name.trim(),
        email: email.trim(),
        role,
        password: password.trim() || undefined,
      });

      if (res && res.success) {
        setCreatedResult({
          tempPassword: res.temporaryPassword,
          inviteToken: res.inviteToken,
          inviteUrl: res.inviteUrl,
          expiresIn: res.expiresIn || '48 hours',
        });
        setSuccessBanner(`Staff member '${name}' created successfully.`);
        fetchStaff();
      } else {
        setErrorBanner(res?.error || 'Failed to create staff member.');
      }
    } catch (err: any) {
      setErrorBanner(err?.message || 'Error creating staff.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateRole = async () => {
    if (!editingTarget) return;
    setSubmittingRole(true);
    try {
      const res = await apiClient.adminUpdateStaffRole(editingTarget.id, targetRole);
      if (res && res.success) {
        setSuccessBanner(res.message || 'Staff role updated successfully.');
        setEditingTarget(null);
        fetchStaff();
      } else {
        setErrorBanner(res?.error || 'Failed to update staff role.');
      }
    } catch (err: any) {
      setErrorBanner(err?.message || 'Error updating role.');
    } finally {
      setSubmittingRole(false);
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
      setErrorBanner(err?.message || 'Error modifying staff account status.');
    }
  };

  const handleRevokeSessions = async (member: StaffItem) => {
    if (
      !window.confirm(
        `Revoke all active sessions for ${member.name}? They will be immediately signed out from all devices.`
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

  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2500);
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
            Admin User & Role-Based Access Control (RBAC)
          </h2>
          <p style={{ color: 'var(--text-secondary, #64748b)', fontSize: 13, margin: '4px 0 0' }}>
            Manage administrative personnel, assign roles (Super Admin, Admin, Reviewer/Mentor,
            Evaluator), and enforce backend permissions.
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
            }}
            variant="primary"
            size="sm"
          >
            <UserPlus size={14} style={{ marginRight: 6 }} />
            Invite Staff Member
          </Button>
        </div>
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
                <th style={{ padding: '12px 16px' }}>Staff Name & Email</th>
                <th style={{ padding: '12px 16px' }}>Role</th>
                <th style={{ padding: '12px 16px' }}>Access Scope</th>
                <th style={{ padding: '12px 16px' }}>Account Status</th>
                <th style={{ padding: '12px 16px' }}>Created Date</th>
                <th style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && staff.length === 0 ? (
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
                    Loading staff directory...
                  </td>
                </tr>
              ) : (
                staff.map((member) => (
                  <tr
                    key={member.id}
                    style={{ borderBottom: '1px solid var(--border-color, #e2e8f0)' }}
                  >
                    <td style={{ padding: '14px 16px' }}>
                      <div style={{ fontWeight: 600, color: 'var(--text-primary, #0f172a)' }}>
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
                      <Badge
                        variant={
                          member.role === 'super_admin'
                            ? 'coral'
                            : member.role === 'admin'
                              ? 'primary'
                              : 'neutral'
                        }
                      >
                        {member.role === 'super_admin'
                          ? 'Super Admin'
                          : member.role === 'admin'
                            ? 'Admin'
                            : member.role === 'reviewer' || member.role === 'mentor'
                              ? 'Reviewer / Mentor'
                              : 'Evaluator'}
                      </Badge>
                    </td>

                    <td
                      style={{
                        padding: '14px 16px',
                        fontSize: 12,
                        color: 'var(--text-secondary, #64748b)',
                      }}
                    >
                      {member.role === 'super_admin'
                        ? 'Full Platform Governance & Staff Admin'
                        : member.role === 'admin'
                          ? 'Operations, Submissions & Tool Management'
                          : 'Submission Reviews & Feedback'}
                    </td>

                    <td style={{ padding: '14px 16px' }}>
                      <Badge variant={member.isActive ? 'success' : 'coral'}>
                        {member.isActive ? 'Active' : 'Disabled'}
                      </Badge>
                    </td>

                    <td
                      style={{
                        padding: '14px 16px',
                        fontSize: 12,
                        color: 'var(--text-secondary, #64748b)',
                      }}
                    >
                      {new Date(member.createdAt).toLocaleDateString()}
                    </td>

                    <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                        <Button
                          onClick={() => {
                            setEditingTarget(member);
                            setTargetRole(member.role);
                          }}
                          variant="secondary"
                          size="sm"
                          title="Change Role"
                        >
                          <Edit2 size={13} style={{ marginRight: 4 }} />
                          Role
                        </Button>
                        <Button
                          onClick={() => handleRevokeSessions(member)}
                          variant="secondary"
                          size="sm"
                          title="Revoke Active Sessions"
                          disabled={revokingId === member.id}
                          style={{ color: 'var(--coral, #f43f5e)' }}
                        >
                          <LogOut size={13} style={{ marginRight: 4 }} />
                          {revokingId === member.id ? 'Revoking...' : 'Revoke'}
                        </Button>
                        <Button
                          onClick={() => handleToggleStatus(member)}
                          variant={member.isActive ? 'danger' : 'secondary'}
                          size="sm"
                          title={member.isActive ? 'Deactivate' : 'Activate'}
                        >
                          {member.isActive ? <XCircle size={13} /> : <CheckCircle2 size={13} />}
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

      {/* Invite / Create Staff Modal */}
      {showCreateModal && (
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
                Invite / Create Staff Member
              </h3>
              <button
                onClick={() => setShowCreateModal(false)}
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
                  background: '#ecfdf5',
                  borderRadius: 8,
                  border: '1px solid #d1fae5',
                  color: '#065f46',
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
                  <CheckCircle2 size={18} /> Staff Account & Invite Token Created
                </div>
                <p style={{ fontSize: 13, margin: 0 }}>
                  Share the temporary credentials or single-use invitation link with the staff
                  member. The invite token is valid for{' '}
                  <strong>{createdResult.expiresIn || '48 hours'}</strong>.
                </p>

                {createdResult.tempPassword && (
                  <div>
                    <div
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        color: '#047857',
                        marginBottom: 4,
                      }}
                    >
                      Temporary Password
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '8px 12px',
                        background: '#fff',
                        borderRadius: 6,
                        border: '1px dashed #10b981',
                        fontFamily: 'monospace',
                        fontSize: 14,
                        fontWeight: 700,
                        color: '#047857',
                      }}
                    >
                      <span>{createdResult.tempPassword}</span>
                      <Button
                        type="button"
                        onClick={() => handleCopy(createdResult.tempPassword!, 'pwd')}
                        variant="secondary"
                        size="sm"
                      >
                        {copiedKey === 'pwd' ? (
                          <Check size={13} style={{ color: '#059669' }} />
                        ) : (
                          <Copy size={13} />
                        )}
                      </Button>
                    </div>
                  </div>
                )}

                {createdResult.inviteToken && (
                  <div>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginBottom: 4,
                      }}
                    >
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          color: '#047857',
                        }}
                      >
                        Single-Use Invite Token (48h Expiry)
                      </span>
                      <span
                        style={{
                          fontSize: 11,
                          background: '#d1fae5',
                          color: '#065f46',
                          padding: '2px 6px',
                          borderRadius: 4,
                        }}
                      >
                        {createdResult.expiresIn || '48h Expiry'}
                      </span>
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '8px 12px',
                        background: '#fff',
                        borderRadius: 6,
                        border: '1px dashed #10b981',
                        fontFamily: 'monospace',
                        fontSize: 12,
                        wordBreak: 'break-all',
                        color: '#047857',
                        gap: 8,
                      }}
                    >
                      <span
                        style={{
                          maxWidth: 320,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {createdResult.inviteToken}
                      </span>
                      <Button
                        type="button"
                        onClick={() => handleCopy(createdResult.inviteToken!, 'token')}
                        variant="secondary"
                        size="sm"
                      >
                        {copiedKey === 'token' ? (
                          <Check size={13} style={{ color: '#059669' }} />
                        ) : (
                          <Copy size={13} />
                        )}
                      </Button>
                    </div>
                  </div>
                )}

                {createdResult.inviteUrl && (
                  <div>
                    <div
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        color: '#047857',
                        marginBottom: 4,
                      }}
                    >
                      Direct Invitation URL
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '8px 12px',
                        background: '#fff',
                        borderRadius: 6,
                        border: '1px dashed #10b981',
                        fontSize: 12,
                        color: '#047857',
                        gap: 8,
                      }}
                    >
                      <span
                        style={{
                          maxWidth: 320,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {createdResult.inviteUrl}
                      </span>
                      <Button
                        type="button"
                        onClick={() => handleCopy(createdResult.inviteUrl!, 'url')}
                        variant="secondary"
                        size="sm"
                      >
                        {copiedKey === 'url' ? (
                          <Check size={13} style={{ color: '#059669' }} />
                        ) : (
                          <Copy size={13} />
                        )}
                      </Button>
                    </div>
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
                  <Button onClick={() => setShowCreateModal(false)} variant="primary" size="sm">
                    Done
                  </Button>
                </div>
              </div>
            ) : (
              <form
                onSubmit={handleCreateStaff}
                style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
              >
                <div>
                  <label
                    style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                  >
                    Full Name *
                  </label>
                  <input
                    type="text"
                    required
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
                    style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                  >
                    Official Email *
                  </label>
                  <input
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

                <div>
                  <label
                    style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                  >
                    Assigned Role *
                  </label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 12px',
                      borderRadius: 6,
                      border: '1px solid var(--border-color, #e2e8f0)',
                      fontSize: 13,
                    }}
                  >
                    <option value="admin">Admin (Platform Operations)</option>
                    <option value="super_admin">Super Admin (Full Governance)</option>
                    <option value="reviewer">Reviewer / Mentor (Submissions)</option>
                    <option value="evaluator">Evaluator (Evaluations Queue)</option>
                  </select>
                </div>

                <div>
                  <label
                    style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                  >
                    Temporary Password (Optional, autogenerated if empty)
                  </label>
                  <input
                    type="password"
                    placeholder="Minimum 8 characters"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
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
                  style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 12 }}
                >
                  <Button
                    onClick={() => setShowCreateModal(false)}
                    type="button"
                    variant="secondary"
                    size="sm"
                  >
                    Cancel
                  </Button>
                  <Button type="submit" disabled={submitting} variant="primary" size="sm">
                    {submitting ? 'Creating...' : 'Create Account'}
                  </Button>
                </div>
              </form>
            )}
          </Surface>
        </div>
      )}

      {/* Change Role Modal */}
      {editingTarget && (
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
          <Surface style={{ width: '100%', maxWidth: 420, borderRadius: 12, padding: 24 }}>
            <h3
              style={{
                fontSize: 18,
                fontWeight: 700,
                margin: '0 0 8px',
                color: 'var(--text-primary, #0f172a)',
              }}
            >
              Update Role for {editingTarget.name}
            </h3>
            <p style={{ fontSize: 13, color: 'var(--text-secondary, #64748b)', marginBottom: 16 }}>
              Select the new administrative authority level for this staff member.
            </p>

            <div style={{ marginBottom: 18 }}>
              <select
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value)}
                style={{
                  width: '100%',
                  padding: '8px 12px',
                  borderRadius: 6,
                  border: '1px solid var(--border-color, #e2e8f0)',
                  fontSize: 13,
                }}
              >
                <option value="admin">Admin</option>
                <option value="super_admin">Super Admin</option>
                <option value="reviewer">Reviewer / Mentor</option>
                <option value="evaluator">Evaluator</option>
              </select>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <Button onClick={() => setEditingTarget(null)} variant="secondary" size="sm">
                Cancel
              </Button>
              <Button
                onClick={handleUpdateRole}
                disabled={submittingRole}
                variant="primary"
                size="sm"
              >
                {submittingRole ? 'Saving...' : 'Update Role'}
              </Button>
            </div>
          </Surface>
        </div>
      )}
    </div>
  );
};
