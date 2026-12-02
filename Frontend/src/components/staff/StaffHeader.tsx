import React, { useState, useEffect, useRef } from 'react';
import {
  ShieldCheck,
  UserCheck,
  LogOut,
  Sun,
  Moon,
  ClipboardList,
  LayoutDashboard,
  Bell,
  Clock,
  Layers,
  Award,
  RefreshCw,
  ArrowRight,
  CheckCircle,
  FileText,
  History,
  Users,
} from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { useLearner, normalizeUserRole } from '../../context/LearnerContext';
import { apiClient } from '../../api/client';
import { PendingSummaryResponse } from '../../types';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';

interface StaffHeaderProps {
  currentPath: string;
  onNavigate: (path: string) => void;
}

export const StaffHeader: React.FC<StaffHeaderProps> = ({ currentPath, onNavigate }) => {
  const { isDark, toggleTheme } = useTheme();
  const { state, logout } = useLearner();
  const user = state?.profile;
  const isAdmin = normalizeUserRole(user?.role) === 'admin';

  // Pending Reviews Dropdown State
  const [showPendingDropdown, setShowPendingDropdown] = useState(false);
  const [pendingSummary, setPendingSummary] = useState<PendingSummaryResponse>({
    success: true,
    totalPending: 0,
    clarityPending: 0,
    focusPending: 0,
    learnersWithPending: [],
    recentPendingSubmissions: [],
  });
  const [pendingLoading, setPendingLoading] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const fetchPending = async () => {
    try {
      setPendingLoading(true);
      const res = await apiClient.getPendingSummary();
      if (res && res.success) {
        setPendingSummary(res);
      }
    } catch (err) {
      console.warn('Pending summary fetch error:', err);
    } finally {
      setPendingLoading(false);
    }
  };

  useEffect(() => {
    if (isAdmin) return;
    fetchPending();
    const interval = setInterval(fetchPending, 30000); // 30s auto-refresh for evaluators only
    const handleRefreshEvent = () => {
      fetchPending();
    };
    window.addEventListener('aiims:evaluator-pending-updated', handleRefreshEvent);
    return () => {
      clearInterval(interval);
      window.removeEventListener('aiims:evaluator-pending-updated', handleRefreshEvent);
    };
  }, [isAdmin]);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowPendingDropdown(false);
      }
    };
    if (showPendingDropdown) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [showPendingDropdown]);

  const handleLogout = async () => {
    try {
      await logout();
      window.location.href = '/staff/login';
    } catch {
      window.location.href = '/staff/login';
    }
  };

  return (
    <header
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 100,
        backgroundColor: 'var(--aiims-bg-card, #ffffff)',
        borderBottom: '1px solid var(--aiims-border-subtle, #e2e8f0)',
        boxShadow: 'var(--aiims-shadow-sm, 0 1px 3px rgba(0,0,0,0.05))',
        padding: 'env(safe-area-inset-top, 0px) 20px 0 20px',
        height: 'calc(64px + env(safe-area-inset-top, 0px))',
        boxSizing: 'border-box',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        transition: 'background-color 0.2s ease, border-color 0.2s ease',
      }}
    >
      {/* Brand & Portal Label */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
        <div
          onClick={() => onNavigate(isAdmin ? '/staff/admin' : '/staff/queue')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            cursor: 'pointer',
            userSelect: 'none',
          }}
        >
          <div
            style={{
              width: '36px',
              height: '36px',
              borderRadius: '10px',
              backgroundColor: 'var(--aiims-sky-subtle, #e0f2fe)',
              color: 'var(--aiims-sky-text, #0369a1)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {isAdmin ? <ShieldCheck size={20} /> : <UserCheck size={20} />}
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span
                style={{
                  fontSize: '17px',
                  fontWeight: 800,
                  color: 'var(--aiims-text-heading, #0f172a)',
                  letterSpacing: '-0.3px',
                }}
              >
                AIIMS
              </span>
              <span
                style={{
                  fontSize: '12px',
                  fontWeight: 700,
                  color: 'var(--aiims-text-muted, #64748b)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.8px',
                }}
              >
                Staff Portal
              </span>
            </div>
            <div style={{ fontSize: '11px', color: 'var(--aiims-text-secondary, #64748b)' }}>
              {isAdmin
                ? 'System Administration & Quality Auditing'
                : 'Prompt Evaluation & Review Portal'}
            </div>
          </div>
        </div>

        {/* Portal Navigation Links - Strictly Separated for Admin vs Evaluator */}
        <nav
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            marginLeft: '16px',
          }}
        >
          {!isAdmin && (
            <>
              <button
                onClick={() => onNavigate('/staff/queue?tab=dashboard')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 12px',
                  borderRadius: '8px',
                  border: 'none',
                  background:
                    currentPath.includes('tab=dashboard') ||
                    currentPath.startsWith('/staff/dashboard') ||
                    currentPath === '/staff/queue'
                      ? 'var(--aiims-sky-subtle, #e0f2fe)'
                      : 'transparent',
                  color:
                    currentPath.includes('tab=dashboard') ||
                    currentPath.startsWith('/staff/dashboard') ||
                    currentPath === '/staff/queue'
                      ? 'var(--aiims-sky-text, #0369a1)'
                      : 'var(--aiims-text-secondary, #64748b)',
                  fontWeight: 700,
                  fontSize: '13px',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                <LayoutDashboard size={15} />
                Dashboard
              </button>

              <button
                onClick={() => onNavigate('/staff/queue?tab=users')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 12px',
                  borderRadius: '8px',
                  border: 'none',
                  background:
                    currentPath.includes('tab=users') ||
                    currentPath.startsWith('/staff/users') ||
                    currentPath.startsWith('/staff/learner')
                      ? 'var(--aiims-sky-subtle, #e0f2fe)'
                      : 'transparent',
                  color:
                    currentPath.includes('tab=users') ||
                    currentPath.startsWith('/staff/users') ||
                    currentPath.startsWith('/staff/learner')
                      ? 'var(--aiims-sky-text, #0369a1)'
                      : 'var(--aiims-text-secondary, #64748b)',
                  fontWeight: 700,
                  fontSize: '13px',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                <Users size={15} />
                Users
              </button>

              <button
                onClick={() => onNavigate('/staff/queue?tab=prompts')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 12px',
                  borderRadius: '8px',
                  border: 'none',
                  background:
                    currentPath.includes('tab=prompts') ||
                    currentPath.startsWith('/staff/prompts')
                      ? 'var(--aiims-sky-subtle, #e0f2fe)'
                      : 'transparent',
                  color:
                    currentPath.includes('tab=prompts') ||
                    currentPath.startsWith('/staff/prompts')
                      ? 'var(--aiims-sky-text, #0369a1)'
                      : 'var(--aiims-text-secondary, #64748b)',
                  fontWeight: 700,
                  fontSize: '13px',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                <FileText size={15} />
                Submissions
              </button>

              <button
                onClick={() => onNavigate('/staff/queue?tab=history')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 12px',
                  borderRadius: '8px',
                  border: 'none',
                  background:
                    currentPath.includes('tab=history') || currentPath.startsWith('/staff/history')
                      ? 'var(--aiims-sky-subtle, #e0f2fe)'
                      : 'transparent',
                  color:
                    currentPath.includes('tab=history') || currentPath.startsWith('/staff/history')
                      ? 'var(--aiims-sky-text, #0369a1)'
                      : 'var(--aiims-text-secondary, #64748b)',
                  fontWeight: 700,
                  fontSize: '13px',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                <History size={15} />
                Review History
              </button>
            </>
          )}

          {isAdmin && (
            <button
              onClick={() => onNavigate('/staff/admin')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 12px',
                borderRadius: '8px',
                border: 'none',
                background: currentPath.startsWith('/staff/admin')
                  ? 'var(--aiims-mint-subtle, #d1fae5)'
                  : 'transparent',
                color: currentPath.startsWith('/staff/admin')
                  ? 'var(--aiims-mint-text, #065f46)'
                  : 'var(--aiims-text-secondary, #64748b)',
                fontWeight: 700,
                fontSize: '13px',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              <ShieldCheck size={15} />
              Admin Console
            </button>
          )}
        </nav>
      </div>

      {/* Right Controls: User, Theme, Sign Out */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
        <Badge variant={isAdmin ? 'primary' : 'success'}>{isAdmin ? 'Admin' : 'Evaluator'}</Badge>

        <span
          style={{
            fontSize: '13px',
            fontWeight: 700,
            color: 'var(--aiims-text-heading, #0f172a)',
            display: 'none',
          }}
          className="staff-user-name"
        >
          {user?.name || 'Staff User'}
        </span>

        {/* Pending Reviews Notification Bell with Badge & Dropdown (Evaluators Only) */}
        {!isAdmin && (
          <div style={{ position: 'relative' }} ref={dropdownRef}>
            <button
              onClick={() => {
                setShowPendingDropdown((prev) => !prev);
                if (!showPendingDropdown) {
                  fetchPending();
                }
              }}
              title="Pending Reviews"
              style={{
                position: 'relative',
                width: '36px',
                height: '36px',
                borderRadius: '8px',
                border: '1px solid var(--aiims-border-subtle, #e2e8f0)',
                backgroundColor: showPendingDropdown
                  ? 'var(--aiims-sky-subtle, #e0f2fe)'
                  : 'var(--aiims-bg-card-subtle, #f8fafc)',
                color: showPendingDropdown
                  ? 'var(--aiims-sky-text, #0369a1)'
                  : 'var(--aiims-text-secondary, #64748b)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              <Bell size={17} />
              {pendingSummary.totalPending > 0 && (
                <span
                  style={{
                    position: 'absolute',
                    top: '-5px',
                    right: '-5px',
                    backgroundColor: '#f59e0b',
                    color: '#ffffff',
                    fontSize: '10px',
                    fontWeight: 800,
                    borderRadius: '10px',
                    minWidth: '18px',
                    height: '18px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '0 4px',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                  }}
                >
                  {pendingSummary.totalPending}
                </span>
              )}
            </button>

            {/* Compact Dropdown Popup */}
            {showPendingDropdown && (
              <div
                style={{
                  position: 'absolute',
                  top: '44px',
                  right: 0,
                  width: '360px',
                  maxWidth: 'calc(100vw - 24px)',
                  backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                  border: '1px solid var(--aiims-border-card, #e2e8f0)',
                  borderRadius: '12px',
                  boxShadow:
                    '0 10px 25px -5px rgba(0, 0, 0, 0.15), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
                  zIndex: 1000,
                  overflow: 'hidden',
                }}
              >
                {/* Dropdown Header */}
                <div
                  style={{
                    padding: '12px 16px',
                    borderBottom: '1px solid var(--aiims-border-subtle, #e2e8f0)',
                    backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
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
                        color: 'var(--aiims-text-heading, #0f172a)',
                      }}
                    >
                      Pending Reviews ({pendingSummary.totalPending})
                    </div>
                    <div
                      style={{
                        fontSize: '11px',
                        color: 'var(--aiims-text-secondary, #64748b)',
                        marginTop: '2px',
                      }}
                    >
                      Click any module, student, or submission below to open
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={fetchPending}
                    disabled={pendingLoading}
                    title="Refresh"
                    style={{
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      color: 'var(--aiims-text-secondary, #64748b)',
                      padding: '4px',
                      display: 'flex',
                      alignItems: 'center',
                    }}
                  >
                    <RefreshCw size={13} className={pendingLoading ? 'aiims-spin' : ''} />
                  </button>
                </div>

                {/* Clickable Module Summary Chips */}
                <div
                  style={{
                    display: 'flex',
                    gap: '8px',
                    padding: '10px 16px',
                    borderBottom: '1px solid var(--aiims-border-subtle, #f1f5f9)',
                    backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                    flexWrap: 'wrap',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setShowPendingDropdown(false);
                      onNavigate('/staff/queue?tab=prompts&status=pending');
                    }}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '10px',
                      fontSize: '11px',
                      fontWeight: 700,
                      backgroundColor: '#fef3c7',
                      color: '#b45309',
                      border: '1px solid #fde68a',
                      cursor: 'pointer',
                    }}
                  >
                    Total Pending: {pendingSummary.totalPending}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowPendingDropdown(false);
                      onNavigate('/staff/queue?tab=prompts&status=pending&module=CLARITY');
                    }}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '10px',
                      fontSize: '11px',
                      fontWeight: 700,
                      backgroundColor: '#eff6ff',
                      color: '#1d4ed8',
                      border: '1px solid #bfdbfe',
                      cursor: 'pointer',
                    }}
                  >
                    Clarity: {pendingSummary.clarityPending}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowPendingDropdown(false);
                      onNavigate('/staff/queue?tab=prompts&status=pending&module=FOCUS');
                    }}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '10px',
                      fontSize: '11px',
                      fontWeight: 700,
                      backgroundColor: '#f5f3ff',
                      color: '#6d28d9',
                      border: '1px solid #ddd6fe',
                      cursor: 'pointer',
                    }}
                  >
                    Focus: {pendingSummary.focusPending}
                  </button>
                </div>

                {/* Scrollable Notification Content */}
                <div style={{ maxHeight: '360px', overflowY: 'auto' }}>
                  {pendingSummary.totalPending === 0 ? (
                    <div
                      style={{
                        padding: '24px 16px',
                        textAlign: 'center',
                        color: '#64748b',
                        fontSize: '13px',
                      }}
                    >
                      <CheckCircle size={24} style={{ color: '#10b981', margin: '0 auto 6px' }} />
                      <div>All submissions evaluated!</div>
                      <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '2px' }}>
                        No pending reviews right now.
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* Student-wise pending counts */}
                      {pendingSummary.learnersWithPending.length > 0 && (
                        <div>
                          <div
                            style={{
                              padding: '8px 16px 4px',
                              fontSize: '10.5px',
                              fontWeight: 800,
                              textTransform: 'uppercase',
                              letterSpacing: '0.6px',
                              color: 'var(--aiims-text-muted, #64748b)',
                            }}
                          >
                            Student-Wise Pending
                          </div>
                          {pendingSummary.learnersWithPending.map((item) => (
                            <button
                              type="button"
                              key={item.learnerId}
                              onClick={() => {
                                setShowPendingDropdown(false);
                                onNavigate(`/staff/learner/${item.learnerId}`);
                              }}
                              style={{
                                width: '100%',
                                textAlign: 'left',
                                background: 'transparent',
                                border: 'none',
                                borderBottom: '1px solid var(--aiims-border-subtle, #f1f5f9)',
                                padding: '9px 16px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                cursor: 'pointer',
                                transition: 'background-color 0.15s ease',
                              }}
                              onMouseEnter={(e) => {
                                e.currentTarget.style.backgroundColor =
                                  'var(--aiims-bg-card-hover, #f8fafc)';
                              }}
                              onMouseLeave={(e) => {
                                e.currentTarget.style.backgroundColor = 'transparent';
                              }}
                            >
                              <div style={{ minWidth: 0, flex: 1, marginRight: '10px' }}>
                                <div
                                  style={{
                                    fontSize: '12.5px',
                                    fontWeight: 700,
                                    color: 'var(--aiims-text-heading, #0f172a)',
                                    whiteSpace: 'nowrap',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                  }}
                                >
                                  {item.learnerName}
                                </div>
                                <div style={{ fontSize: '11px', color: '#b45309', fontWeight: 600 }}>
                                  {item.pendingCount} Pending ({item.clarityPending} Clarity,{' '}
                                  {item.focusPending} Focus)
                                </div>
                              </div>

                              <span
                                style={{
                                  padding: '3px 9px',
                                  borderRadius: '6px',
                                  backgroundColor: 'var(--aiims-primary, #6366f1)',
                                  color: '#ffffff',
                                  fontSize: '11px',
                                  fontWeight: 700,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  flexShrink: 0,
                                }}
                              >
                                Profile <ArrowRight size={11} />
                              </span>
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Recent Pending Submissions (Opens exact question workspace) */}
                      {Array.isArray(pendingSummary.recentPendingSubmissions) &&
                        pendingSummary.recentPendingSubmissions.length > 0 && (
                          <div>
                            <div
                              style={{
                                padding: '10px 16px 4px',
                                fontSize: '10.5px',
                                fontWeight: 800,
                                textTransform: 'uppercase',
                                letterSpacing: '0.6px',
                                color: 'var(--aiims-text-muted, #64748b)',
                              }}
                            >
                              Recent Pending Submissions
                            </div>
                            {pendingSummary.recentPendingSubmissions.map((sub) => (
                              <button
                                type="button"
                                key={sub.id}
                                onClick={() => {
                                  setShowPendingDropdown(false);
                                  onNavigate(`/staff/review/${sub.id}`);
                                }}
                                style={{
                                  width: '100%',
                                  textAlign: 'left',
                                  background: 'transparent',
                                  border: 'none',
                                  borderBottom: '1px solid var(--aiims-border-subtle, #f1f5f9)',
                                  padding: '9px 16px',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: '8px',
                                  cursor: 'pointer',
                                  transition: 'background-color 0.15s ease',
                                }}
                                onMouseEnter={(e) => {
                                  e.currentTarget.style.backgroundColor =
                                    'var(--aiims-bg-card-hover, #f8fafc)';
                                }}
                                onMouseLeave={(e) => {
                                  e.currentTarget.style.backgroundColor = 'transparent';
                                }}
                              >
                                <div style={{ minWidth: 0, flex: 1 }}>
                                  <div
                                    style={{
                                      fontSize: '12.5px',
                                      fontWeight: 700,
                                      color: 'var(--aiims-text-heading, #0f172a)',
                                      whiteSpace: 'nowrap',
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                    }}
                                  >
                                    {sub.taskTitle}
                                  </div>
                                  <div
                                    style={{
                                      fontSize: '11px',
                                      color: 'var(--aiims-text-secondary, #64748b)',
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: '6px',
                                      marginTop: '2px',
                                    }}
                                  >
                                    <span>{sub.learnerName}</span>
                                    <span>·</span>
                                    <span
                                      style={{
                                        fontWeight: 700,
                                        color: sub.module === 'FOCUS' ? '#6d28d9' : '#0284c7',
                                      }}
                                    >
                                      {sub.module === 'FOCUS' ? 'Focus' : 'Clarity'}
                                    </span>
                                  </div>
                                </div>
                                <ArrowRight size={13} color="var(--aiims-primary, #6366f1)" />
                              </button>
                            ))}
                          </div>
                        )}
                    </>
                  )}
                </div>

                {/* Dropdown Footer */}
                <div
                  style={{
                    padding: '8px 16px',
                    backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
                    borderTop: '1px solid var(--aiims-border-subtle, #e2e8f0)',
                    textAlign: 'center',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setShowPendingDropdown(false);
                      onNavigate('/staff/queue?tab=prompts&status=pending');
                    }}
                    style={{
                      background: 'none',
                      border: 'none',
                      fontSize: '12px',
                      fontWeight: 700,
                      color: 'var(--aiims-primary, #6366f1)',
                      cursor: 'pointer',
                    }}
                  >
                    Open Pending Review Queue →
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Theme Toggle */}
        <button
          onClick={toggleTheme}
          title="Toggle Theme"
          style={{
            width: '36px',
            height: '36px',
            borderRadius: '8px',
            border: '1px solid var(--aiims-border-subtle, #e2e8f0)',
            backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
            color: 'var(--aiims-text-secondary, #64748b)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          {isDark ? <Sun size={17} /> : <Moon size={17} />}
        </button>

        {/* Logout Button */}
        <Button variant="outline" size="sm" onClick={handleLogout} icon={<LogOut size={14} />}>
          Sign Out
        </Button>
      </div>
    </header>
  );
};
