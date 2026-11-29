import React, { useState, useEffect } from 'react';
import {
  Users,
  CheckCircle2,
  Clock,
  Coins,
  TrendingUp,
  BarChart3,
  Award,
  Sparkles,
  RefreshCw,
  ArrowUpRight,
  ShieldAlert,
  ArrowRight,
  Activity,
  Layers,
  Wrench,
  AlertCircle,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';

interface DashboardAnalyticsData {
  overview: {
    totalLearners: number;
    activeLearners: number;
    newToday: number;
    newWeek: number;
    newMonth: number;
    completedAssessments: number;
    claritySubmissions: number;
    focusSubmissions: number;
    pendingReviews: number;
    acceptedSubmissions: number;
    rejectedSubmissions: number;
  };
  wallet: {
    totalCreditsIssued: number;
    totalCreditsConsumed: number;
    totalRefunded: number;
    activeWalletUsers: number;
    totalTransactions: number;
  };
  analytics: {
    dailyTrends: Array<{
      date: string;
      registrations: number;
      submissions: number;
    }>;
    moduleCompletionStats: Array<{
      id: string;
      name: string;
      completed: number;
      total: number;
    }>;
    topTools: Array<{
      id: string;
      name: string;
      category: string;
      provider: string;
      verificationStatus: string;
    }>;
  };
}

interface AdminOverviewDashboardViewProps {
  onNavigateTab?: (tab: string) => void;
}

export const AdminOverviewDashboardView: React.FC<AdminOverviewDashboardViewProps> = ({
  onNavigateTab,
}) => {
  const [data, setData] = useState<DashboardAnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchAnalytics = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.adminGetDashboardAnalytics();
      if (res && res.success) {
        setData(res);
      } else {
        setError(res?.error || 'Failed to fetch executive dashboard analytics.');
      }
    } catch (err: any) {
      setError(err?.message || 'Error connecting to analytics server.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAnalytics();
  }, []);

  if (loading && !data) {
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '60px 20px',
        }}
      >
        <RefreshCw
          size={36}
          className="animate-spin"
          style={{ color: 'var(--aiims-purple, #6366f1)', marginBottom: 16 }}
        />
        <p style={{ color: 'var(--text-secondary, #64748b)', fontSize: 15, fontWeight: 500 }}>
          Aggregating authoritative platform analytics...
        </p>
      </div>
    );
  }

  if (error && !data) {
    return (
      <Surface style={{ padding: 32, textAlign: 'center', margin: '20px 0' }}>
        <AlertCircle size={40} style={{ color: '#ef4444', margin: '0 auto 16px' }} />
        <h3
          style={{
            fontSize: 18,
            fontWeight: 600,
            color: 'var(--text-primary, #0f172a)',
            marginBottom: 8,
          }}
        >
          Dashboard Telemetry Unavailable
        </h3>
        <p style={{ color: 'var(--text-secondary, #64748b)', fontSize: 14, marginBottom: 20 }}>
          {error}
        </p>
        <Button onClick={fetchAnalytics} variant="primary">
          <RefreshCw size={15} style={{ marginRight: 8 }} />
          Retry Aggregation
        </Button>
      </Surface>
    );
  }

  const overview = data?.overview || {
    totalLearners: 0,
    activeLearners: 0,
    newToday: 0,
    newWeek: 0,
    newMonth: 0,
    completedAssessments: 0,
    claritySubmissions: 0,
    focusSubmissions: 0,
    pendingReviews: 0,
    acceptedSubmissions: 0,
    rejectedSubmissions: 0,
  };

  const wallet = data?.wallet || {
    totalCreditsIssued: 0,
    totalCreditsConsumed: 0,
    totalRefunded: 0,
    activeWalletUsers: 0,
    totalTransactions: 0,
  };

  const analytics = data?.analytics || {
    dailyTrends: [],
    moduleCompletionStats: [],
    topTools: [],
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      {/* Top Welcome / Header Bar */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 16,
        }}
      >
        <div>
          <h2
            style={{
              fontSize: 24,
              fontWeight: 700,
              color: 'var(--text-primary, #0f172a)',
              margin: 0,
            }}
          >
            Executive Operations Dashboard
          </h2>
          <p style={{ color: 'var(--text-secondary, #64748b)', fontSize: 14, margin: '4px 0 0' }}>
            Authoritative, real-time telemetry from AIIMS learning engine, submission pipelines, and
            credit economy.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <Button onClick={fetchAnalytics} variant="secondary" size="sm">
            <RefreshCw
              size={14}
              style={{ marginRight: 6 }}
              className={loading ? 'animate-spin' : ''}
            />
            Refresh Data
          </Button>
          {overview.pendingReviews > 0 && onNavigateTab && (
            <Button
              onClick={() => onNavigateTab('submissions')}
              variant="primary"
              size="sm"
              style={{ background: '#f59e0b', borderColor: '#d97706', color: '#fff' }}
            >
              <Clock size={14} style={{ marginRight: 6 }} />
              {overview.pendingReviews} Pending Review{overview.pendingReviews > 1 ? 's' : ''}
            </Button>
          )}
        </div>
      </div>

      {/* 1. Platform Overview KPI Grid */}
      <div>
        <h3
          style={{
            fontSize: 14,
            fontWeight: 600,
            color: 'var(--text-secondary, #64748b)',
            textTransform: 'uppercase',
            letterSpacing: 0.5,
            marginBottom: 12,
          }}
        >
          Platform Overview
        </h3>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: 16,
          }}
        >
          {/* Total Registered Learners */}
          <Surface style={{ padding: 20, position: 'relative', overflow: 'hidden' }}>
            <div
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}
            >
              <div>
                <span
                  style={{
                    fontSize: 12,
                    fontWeight: 600,
                    color: 'var(--text-secondary, #64748b)',
                    textTransform: 'uppercase',
                  }}
                >
                  Total Learners
                </span>
                <div
                  style={{
                    fontSize: 28,
                    fontWeight: 700,
                    color: 'var(--text-primary, #0f172a)',
                    marginTop: 4,
                  }}
                >
                  {overview.totalLearners.toLocaleString()}
                </div>
              </div>
              <div
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 10,
                  backgroundColor: 'rgba(99, 102, 241, 0.1)',
                  color: 'var(--aiims-purple, #6366f1)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Users size={22} />
              </div>
            </div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                marginTop: 12,
                fontSize: 12,
                color: '#10b981',
                fontWeight: 500,
              }}
            >
              <TrendingUp size={14} />
              <span>
                +{overview.newWeek} this week ({overview.newToday} today)
              </span>
            </div>
          </Surface>

          {/* Active Learners */}
          <Surface style={{ padding: 20 }}>
            <div
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}
            >
              <div>
                <span
                  style={{
                    fontSize: 12,
                    fontWeight: 600,
                    color: 'var(--text-secondary, #64748b)',
                    textTransform: 'uppercase',
                  }}
                >
                  Active Accounts
                </span>
                <div
                  style={{
                    fontSize: 28,
                    fontWeight: 700,
                    color: 'var(--text-primary, #0f172a)',
                    marginTop: 4,
                  }}
                >
                  {overview.activeLearners.toLocaleString()}
                </div>
              </div>
              <div
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 10,
                  backgroundColor: 'rgba(16, 185, 129, 0.1)',
                  color: '#10b981',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Activity size={22} />
              </div>
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary, #64748b)', marginTop: 12 }}>
              {overview.totalLearners > 0
                ? `${Math.round((overview.activeLearners / overview.totalLearners) * 100)}% platform activation rate`
                : '100% active'}
            </div>
          </Surface>

          {/* Completed Assessments */}
          <Surface style={{ padding: 20 }}>
            <div
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}
            >
              <div>
                <span
                  style={{
                    fontSize: 12,
                    fontWeight: 600,
                    color: 'var(--text-secondary, #64748b)',
                    textTransform: 'uppercase',
                  }}
                >
                  Completed Assessments
                </span>
                <div
                  style={{
                    fontSize: 28,
                    fontWeight: 700,
                    color: 'var(--text-primary, #0f172a)',
                    marginTop: 4,
                  }}
                >
                  {overview.completedAssessments.toLocaleString()}
                </div>
              </div>
              <div
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 10,
                  backgroundColor: 'rgba(14, 165, 233, 0.1)',
                  color: '#0284c7',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <CheckCircle2 size={22} />
              </div>
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary, #64748b)', marginTop: 12 }}>
              {overview.totalLearners > 0
                ? `${Math.round((overview.completedAssessments / overview.totalLearners) * 100)}% diagnostic coverage`
                : 'Diagnostics pending'}
            </div>
          </Surface>

          {/* Clarity & Focus Activity */}
          <Surface style={{ padding: 20 }}>
            <div
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}
            >
              <div>
                <span
                  style={{
                    fontSize: 12,
                    fontWeight: 600,
                    color: 'var(--text-secondary, #64748b)',
                    textTransform: 'uppercase',
                  }}
                >
                  Execution Submissions
                </span>
                <div
                  style={{
                    fontSize: 28,
                    fontWeight: 700,
                    color: 'var(--text-primary, #0f172a)',
                    marginTop: 4,
                  }}
                >
                  {(overview.claritySubmissions + overview.focusSubmissions).toLocaleString()}
                </div>
              </div>
              <div
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 10,
                  backgroundColor: 'rgba(168, 85, 247, 0.1)',
                  color: '#9333ea',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Layers size={22} />
              </div>
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary, #64748b)', marginTop: 12 }}>
              {overview.claritySubmissions} Clarity + {overview.focusSubmissions} Focus challenges
            </div>
          </Surface>
        </div>
      </div>

      {/* 2. AI Wallet & Credits Economy Grid */}
      <div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 12,
          }}
        >
          <h3
            style={{
              fontSize: 14,
              fontWeight: 600,
              color: 'var(--text-secondary, #64748b)',
              textTransform: 'uppercase',
              letterSpacing: 0.5,
              margin: 0,
            }}
          >
            AI Wallet & Authoritative Credits Economy
          </h3>
          {onNavigateTab && (
            <button
              onClick={() => onNavigateTab('creditConfig')}
              style={{
                background: 'none',
                border: 'none',
                color: 'var(--aiims-purple, #6366f1)',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              Open Wallet Ledger <ArrowRight size={14} />
            </button>
          )}
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: 16,
          }}
        >
          {/* Total Issued Credits */}
          <Surface style={{ padding: 18, borderLeft: '4px solid #10b981' }}>
            <div style={{ fontSize: 12, color: 'var(--text-secondary, #64748b)', fontWeight: 600 }}>
              Total Issued
            </div>
            <div style={{ fontSize: 24, fontWeight: 700, color: '#10b981', marginTop: 4 }}>
              +{wallet.totalCreditsIssued.toLocaleString()} AC
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-secondary, #64748b)', marginTop: 8 }}>
              Rewards, diagnostic grants & allocations
            </div>
          </Surface>

          {/* Total Consumed Credits */}
          <Surface style={{ padding: 18, borderLeft: '4px solid #ef4444' }}>
            <div style={{ fontSize: 12, color: 'var(--text-secondary, #64748b)', fontWeight: 600 }}>
              Total Consumed
            </div>
            <div style={{ fontSize: 24, fontWeight: 700, color: '#ef4444', marginTop: 4 }}>
              -{wallet.totalCreditsConsumed.toLocaleString()} AC
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-secondary, #64748b)', marginTop: 8 }}>
              Task executions & prompt paste charges
            </div>
          </Surface>

          {/* Active Wallet Users */}
          <Surface style={{ padding: 18, borderLeft: '4px solid var(--aiims-purple, #6366f1)' }}>
            <div style={{ fontSize: 12, color: 'var(--text-secondary, #64748b)', fontWeight: 600 }}>
              Active Wallet Holders
            </div>
            <div
              style={{
                fontSize: 24,
                fontWeight: 700,
                color: 'var(--aiims-purple, #6366f1)',
                marginTop: 4,
              }}
            >
              {wallet.activeWalletUsers.toLocaleString()}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-secondary, #64748b)', marginTop: 8 }}>
              Learners holding positive credit balance
            </div>
          </Surface>

          {/* Total Transactions */}
          <Surface style={{ padding: 18, borderLeft: '4px solid #f59e0b' }}>
            <div style={{ fontSize: 12, color: 'var(--text-secondary, #64748b)', fontWeight: 600 }}>
              Ledger Transactions
            </div>
            <div
              style={{
                fontSize: 24,
                fontWeight: 700,
                color: 'var(--text-primary, #0f172a)',
                marginTop: 4,
              }}
            >
              {wallet.totalTransactions.toLocaleString()}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-secondary, #64748b)', marginTop: 8 }}>
              {wallet.totalRefunded > 0
                ? `${wallet.totalRefunded} AC refunded`
                : 'Zero transaction disputes'}
            </div>
          </Surface>
        </div>
      </div>

      {/* 3. Analytics: Daily Trends & 10-Module Completion Rates */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))',
          gap: 20,
        }}
      >
        {/* Daily Trends (7 Days) */}
        <Surface style={{ padding: 24 }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 16,
            }}
          >
            <h4
              style={{
                fontSize: 16,
                fontWeight: 600,
                color: 'var(--text-primary, #0f172a)',
                margin: 0,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <BarChart3 size={18} style={{ color: 'var(--aiims-purple, #6366f1)' }} />
              7-Day Activity Trends
            </h4>
            <span style={{ fontSize: 12, color: 'var(--text-secondary, #64748b)' }}>
              Past 7 days
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {analytics.dailyTrends.map((trend, idx) => (
              <div
                key={idx}
                style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 13 }}
              >
                <span
                  style={{ width: 50, color: 'var(--text-secondary, #64748b)', fontWeight: 500 }}
                >
                  {trend.date}
                </span>
                <div
                  style={{
                    flex: 1,
                    display: 'flex',
                    gap: 4,
                    height: 16,
                    background: 'rgba(0,0,0,0.04)',
                    borderRadius: 4,
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      width: `${Math.min(100, (trend.registrations / (overview.totalLearners || 1)) * 500)}%`,
                      background: 'var(--aiims-purple, #6366f1)',
                      borderRadius: 2,
                    }}
                    title={`${trend.registrations} registrations`}
                  />
                  <div
                    style={{
                      width: `${Math.min(100, (trend.submissions / 10) * 100)}%`,
                      background: '#10b981',
                      borderRadius: 2,
                    }}
                    title={`${trend.submissions} submissions`}
                  />
                </div>
                <div
                  style={{
                    display: 'flex',
                    gap: 8,
                    fontSize: 12,
                    minWidth: 100,
                    justifyContent: 'flex-end',
                  }}
                >
                  <span style={{ color: 'var(--aiims-purple, #6366f1)', fontWeight: 600 }}>
                    +{trend.registrations} user
                  </span>
                  <span style={{ color: '#10b981', fontWeight: 600 }}>{trend.submissions} sub</span>
                </div>
              </div>
            ))}
          </div>
          <div
            style={{
              display: 'flex',
              gap: 16,
              marginTop: 16,
              paddingTop: 12,
              borderTop: '1px solid var(--border-color, #e2e8f0)',
              fontSize: 12,
              color: 'var(--text-secondary, #64748b)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <div
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: 2,
                  background: 'var(--aiims-purple, #6366f1)',
                }}
              />
              <span>Learner Registrations</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <div style={{ width: 10, height: 10, borderRadius: 2, background: '#10b981' }} />
              <span>Challenge Submissions</span>
            </div>
          </div>
        </Surface>

        {/* 10-Module Completion Progress */}
        <Surface style={{ padding: 24 }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 16,
            }}
          >
            <h4
              style={{
                fontSize: 16,
                fontWeight: 600,
                color: 'var(--text-primary, #0f172a)',
                margin: 0,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <Sparkles size={18} style={{ color: '#9333ea' }} />
              Module Progression & Engagement
            </h4>
            {onNavigateTab && (
              <button
                onClick={() => onNavigateTab('modules')}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--aiims-purple, #6366f1)',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                View All 10 Modules ↗
              </button>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {analytics.moduleCompletionStats.map((mod) => {
              const rate =
                mod.total > 0 ? Math.min(100, Math.round((mod.completed / mod.total) * 100)) : 0;
              return (
                <div key={mod.id}>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: 13,
                      marginBottom: 4,
                    }}
                  >
                    <span style={{ fontWeight: 500, color: 'var(--text-primary, #0f172a)' }}>
                      {mod.name}
                    </span>
                    <span style={{ color: 'var(--text-secondary, #64748b)', fontWeight: 600 }}>
                      {mod.completed} learners ({rate}%)
                    </span>
                  </div>
                  <div
                    style={{
                      width: '100%',
                      height: 7,
                      borderRadius: 4,
                      background: 'rgba(0,0,0,0.06)',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        width: `${rate}%`,
                        height: '100%',
                        borderRadius: 4,
                        background:
                          rate >= 70
                            ? '#10b981'
                            : rate >= 40
                              ? 'var(--aiims-purple, #6366f1)'
                              : '#f59e0b',
                        transition: 'width 0.4s ease',
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </Surface>
      </div>

      {/* 4. Top Verified Tools & Quick Review Summary */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))',
          gap: 20,
        }}
      >
        {/* Top Verified Tools */}
        <Surface style={{ padding: 24 }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 16,
            }}
          >
            <h4
              style={{
                fontSize: 16,
                fontWeight: 600,
                color: 'var(--text-primary, #0f172a)',
                margin: 0,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <Wrench size={18} style={{ color: '#0ea5e9' }} />
              Verified Ecosystem Tools
            </h4>
            {onNavigateTab && (
              <button
                onClick={() => onNavigateTab('tools')}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--aiims-purple, #6366f1)',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Manage 33 Domains ↗
              </button>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {analytics.topTools.map((tool) => (
              <div
                key={tool.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '10px 12px',
                  borderRadius: 8,
                  backgroundColor: 'rgba(0,0,0,0.02)',
                  border: '1px solid var(--border-color, #e2e8f0)',
                }}
              >
                <div>
                  <div
                    style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary, #0f172a)' }}
                  >
                    {tool.name}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary, #64748b)' }}>
                    {tool.provider} • {tool.category}
                  </div>
                </div>
                <Badge variant={tool.verificationStatus === 'VERIFIED' ? 'success' : 'neutral'}>
                  {tool.verificationStatus}
                </Badge>
              </div>
            ))}
          </div>
        </Surface>

        {/* Submission Review Pipeline Summary */}
        <Surface style={{ padding: 24 }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 16,
            }}
          >
            <h4
              style={{
                fontSize: 16,
                fontWeight: 600,
                color: 'var(--text-primary, #0f172a)',
                margin: 0,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <ShieldAlert size={18} style={{ color: '#f59e0b' }} />
              Submissions Review Status
            </h4>
            {onNavigateTab && (
              <button
                onClick={() => onNavigateTab('submissions')}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--aiims-purple, #6366f1)',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Open Review Queue ↗
              </button>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                padding: '12px 14px',
                borderRadius: 8,
                background: '#fffbeb',
                border: '1px solid #fef3c7',
              }}
            >
              <span style={{ fontSize: 13, fontWeight: 600, color: '#92400e' }}>
                Awaiting Review
              </span>
              <span style={{ fontSize: 15, fontWeight: 700, color: '#b45309' }}>
                {overview.pendingReviews}
              </span>
            </div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                padding: '12px 14px',
                borderRadius: 8,
                background: '#ecfdf5',
                border: '1px solid #d1fae5',
              }}
            >
              <span style={{ fontSize: 13, fontWeight: 600, color: '#065f46' }}>
                Accepted / Approved
              </span>
              <span style={{ fontSize: 15, fontWeight: 700, color: '#047857' }}>
                {overview.acceptedSubmissions}
              </span>
            </div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                padding: '12px 14px',
                borderRadius: 8,
                background: '#fef2f2',
                border: '1px solid #fee2e2',
              }}
            >
              <span style={{ fontSize: 13, fontWeight: 600, color: '#991b1b' }}>
                Revision / Rejected
              </span>
              <span style={{ fontSize: 15, fontWeight: 700, color: '#b91c1c' }}>
                {overview.rejectedSubmissions}
              </span>
            </div>
          </div>
        </Surface>
      </div>
    </div>
  );
};
