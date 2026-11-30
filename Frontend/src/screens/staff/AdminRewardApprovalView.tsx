import React, { useState, useEffect } from 'react';
import {
  Award,
  CheckCircle2,
  XCircle,
  Clock,
  Search,
  Filter,
  AlertCircle,
  RefreshCw,
  ExternalLink,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';

interface RewardItem {
  attemptId: string;
  assignmentId: string;
  learnerId: string;
  learnerName: string;
  learnerEmail: string;
  questionId: string;
  questionTitle: string;
  topic: string;
  level: string;
  score: number;
  submittedAt: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  rewardAmount?: number;
  approvedAt?: string;
  approvedBy?: string;
  rejectionReason?: string;
  transactionId?: string;
}

export const AdminRewardApprovalView: React.FC = () => {
  const [items, setItems] = useState<RewardItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [filterStatus, setFilterStatus] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'>(
    'ALL'
  );
  const [search, setSearch] = useState('');
  const [stats, setStats] = useState({ total: 0, pending: 0, approved: 0, rejected: 0 });
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [processingId, setProcessingId] = useState<string | null>(null);

  const fetchRewards = async () => {
    setLoading(true);
    setActionError(null);
    try {
      const res = await apiClient.adminGetEligibleRewards({
        status: filterStatus,
        search: search.trim() || undefined,
        limit: 100,
      });

      if (res && res.success) {
        setItems(res.items || []);
        setStats({
          total: res.total || 0,
          pending: res.pendingCount || 0,
          approved: res.approvedCount || 0,
          rejected: res.rejectedCount || 0,
        });
      }
    } catch (err: any) {
      setActionError(err.message || 'Failed to fetch reward attempts.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRewards();
  }, [filterStatus]);

  const handleApprove = async (attemptId: string) => {
    if (!window.confirm('Approve this submission and credit +15 AC to the learner wallet?')) return;
    setProcessingId(attemptId);
    setActionError(null);
    try {
      const res = await apiClient.adminApproveReward(attemptId, {
        rewardAmount: 15,
        note: 'High-performance reward approved by Admin (Score > 95)',
      });
      if (res && res.success) {
        setActionSuccess(`Approved! +${res.rewardAmount || 15} AC credited successfully.`);
        fetchRewards();
      } else {
        setActionError(res?.error || 'Failed to approve reward.');
      }
    } catch (err: any) {
      setActionError(err.message || 'Error executing reward approval.');
    } finally {
      setProcessingId(null);
    }
  };

  const handleReject = async (attemptId: string) => {
    const reason = window.prompt('Enter reason for rejecting this reward request:');
    if (!reason || !reason.trim()) return;

    setProcessingId(attemptId);
    setActionError(null);
    try {
      const res = await apiClient.adminRejectReward(attemptId, reason.trim());
      if (res && res.success) {
        setActionSuccess('Reward request rejected.');
        fetchRewards();
      } else {
        setActionError(res?.error || 'Failed to reject reward.');
      }
    } catch (err: any) {
      setActionError(err.message || 'Error rejecting reward.');
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Overview Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: '14px',
        }}
      >
        <Surface variant="bordered" padding="md" style={{ borderLeft: '4px solid #6366f1' }}>
          <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>
            Total Eligible (≥95%)
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>
            {stats.total}
          </div>
        </Surface>

        <Surface variant="bordered" padding="md" style={{ borderLeft: '4px solid #f59e0b' }}>
          <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>Pending Review</div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#b45309', marginTop: '4px' }}>
            {stats.pending}
          </div>
        </Surface>

        <Surface variant="bordered" padding="md" style={{ borderLeft: '4px solid #10b981' }}>
          <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>
            Approved (+10 AC)
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#047857', marginTop: '4px' }}>
            {stats.approved}
          </div>
        </Surface>

        <Surface variant="bordered" padding="md" style={{ borderLeft: '4px solid #ef4444' }}>
          <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>Rejected</div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#b91c1c', marginTop: '4px' }}>
            {stats.rejected}
          </div>
        </Surface>
      </div>

      {/* Action Messages */}
      {actionSuccess && (
        <div
          style={{
            padding: '10px 14px',
            borderRadius: '8px',
            backgroundColor: '#ecfdf5',
            color: '#065f46',
            fontSize: '13px',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <CheckCircle2 size={16} />
            <span>{actionSuccess}</span>
          </div>
          <button
            onClick={() => setActionSuccess(null)}
            style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'inherit' }}
          >
            ✕
          </button>
        </div>
      )}

      {actionError && (
        <div
          style={{
            padding: '10px 14px',
            borderRadius: '8px',
            backgroundColor: '#fef2f2',
            color: '#991b1b',
            fontSize: '13px',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <AlertCircle size={16} />
            <span>{actionError}</span>
          </div>
          <button
            onClick={() => setActionError(null)}
            style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'inherit' }}
          >
            ✕
          </button>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '12px',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {(['ALL', 'PENDING', 'APPROVED', 'REJECTED'] as const).map((st) => (
            <button
              key={st}
              onClick={() => setFilterStatus(st)}
              style={{
                padding: '6px 14px',
                borderRadius: '8px',
                fontSize: '12.5px',
                fontWeight: 700,
                border: filterStatus === st ? '1px solid #6366f1' : '1px solid #cbd5e1',
                backgroundColor: filterStatus === st ? '#eef2ff' : '#ffffff',
                color: filterStatus === st ? '#4f46e5' : '#475569',
                cursor: 'pointer',
              }}
            >
              {st}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <input
            type="text"
            placeholder="Search learner, task, topic..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && fetchRewards()}
            style={{
              padding: '7px 12px',
              borderRadius: '8px',
              border: '1px solid #cbd5e1',
              fontSize: '13px',
              outline: 'none',
              width: '240px',
            }}
          />
          <Button variant="secondary" size="sm" onClick={fetchRewards} icon={<Search size={14} />}>
            Search
          </Button>
          <Button variant="ghost" size="sm" onClick={fetchRewards} icon={<RefreshCw size={14} />}>
            Refresh
          </Button>
        </div>
      </div>

      {/* Table */}
      <Surface variant="bordered" padding="none" style={{ overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <table
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              textAlign: 'left',
              fontSize: '13px',
            }}
          >
            <thead>
              <tr
                style={{
                  backgroundColor: '#f8fafc',
                  borderBottom: '1px solid #e2e8f0',
                  color: '#475569',
                }}
              >
                <th style={{ padding: '12px 16px', fontWeight: 700 }}>Learner</th>
                <th style={{ padding: '12px 16px', fontWeight: 700 }}>Task / Question</th>
                <th style={{ padding: '12px 16px', fontWeight: 700 }}>Module / Level</th>
                <th style={{ padding: '12px 16px', fontWeight: 700 }}>Score</th>
                <th style={{ padding: '12px 16px', fontWeight: 700 }}>Status</th>
                <th style={{ padding: '12px 16px', fontWeight: 700, textAlign: 'right' }}>
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td
                    colSpan={6}
                    style={{ padding: '32px', textAlign: 'center', color: '#64748b' }}
                  >
                    Loading high-score reward attempts...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    style={{ padding: '32px', textAlign: 'center', color: '#64748b' }}
                  >
                    No eligible reward submissions found for this filter.
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr
                    key={item.attemptId}
                    style={{
                      borderBottom: '1px solid #f1f5f9',
                      transition: 'background 0.15s ease',
                    }}
                  >
                    <td style={{ padding: '12px 16px' }}>
                      <div style={{ fontWeight: 700, color: '#0f172a' }}>{item.learnerName}</div>
                      <div style={{ fontSize: '11.5px', color: '#64748b' }}>
                        {item.learnerEmail}
                      </div>
                    </td>
                    <td style={{ padding: '12px 16px' }}>
                      <div style={{ fontWeight: 600, color: '#1e293b' }}>{item.questionTitle}</div>
                      <div style={{ fontSize: '11.5px', color: '#94a3b8' }}>{item.questionId}</div>
                    </td>
                    <td style={{ padding: '12px 16px' }}>
                      <div style={{ fontWeight: 600 }}>{item.topic}</div>
                      <div style={{ fontSize: '11.5px', color: '#64748b' }}>{item.level}</div>
                    </td>
                    <td style={{ padding: '12px 16px' }}>
                      <span
                        style={{
                          fontWeight: 800,
                          color: '#059669',
                          backgroundColor: '#ecfdf5',
                          padding: '3px 8px',
                          borderRadius: '6px',
                        }}
                      >
                        {item.score}%
                      </span>
                    </td>
                    <td style={{ padding: '12px 16px' }}>
                      {item.status === 'APPROVED' && (
                        <div>
                          <Badge variant="success" size="sm">
                            Approved (+{item.rewardAmount || 15} AC)
                          </Badge>
                          {item.transactionId && (
                            <div
                              style={{
                                fontSize: '10.5px',
                                color: '#64748b',
                                marginTop: '2px',
                                fontFamily: 'monospace',
                              }}
                            >
                              Tx: {item.transactionId.substring(0, 14)}...
                            </div>
                          )}
                        </div>
                      )}
                      {item.status === 'PENDING' && (
                        <Badge variant="warning" size="sm">
                          Pending Review
                        </Badge>
                      )}
                      {item.status === 'REJECTED' && (
                        <span title={item.rejectionReason}>
                          <Badge variant="coral" size="sm">
                            Rejected
                          </Badge>
                        </span>
                      )}
                    </td>
                    <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                      {item.status === 'PENDING' ? (
                        <div style={{ display: 'inline-flex', gap: '6px' }}>
                          <Button
                            variant="primary"
                            size="sm"
                            disabled={processingId === item.attemptId}
                            onClick={() => handleApprove(item.attemptId)}
                          >
                            Approve (+10 AC)
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={processingId === item.attemptId}
                            onClick={() => handleReject(item.attemptId)}
                          >
                            Reject
                          </Button>
                        </div>
                      ) : item.status === 'APPROVED' ? (
                        <span style={{ fontSize: '12px', color: '#059669', fontWeight: 600 }}>
                          Credited to wallet
                        </span>
                      ) : (
                        <span style={{ fontSize: '12px', color: '#94a3b8' }}>
                          {item.rejectionReason || 'Declined'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Surface>
    </div>
  );
};
