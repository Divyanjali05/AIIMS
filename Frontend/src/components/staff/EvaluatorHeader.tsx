import React, { useState, useEffect, useRef } from 'react';
import {
  Bell,
  Sun,
  Moon,
  LogOut,
  RefreshCw,
  ArrowRight,
  CheckCircle,
  ChevronRight,
} from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { useLearner } from '../../context/LearnerContext';
import { apiClient } from '../../api/client';
import { PendingSummaryResponse } from '../../types';
import { Badge } from '../common/Badge';

interface EvaluatorHeaderProps {
  currentPath: string;
  onNavigate: (path: string) => void;
}

export const EvaluatorHeader: React.FC<EvaluatorHeaderProps> = ({ currentPath, onNavigate }) => {
  const { isDark, toggleTheme } = useTheme();
  const { state, logout } = useLearner();
  const user = state?.profile;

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
      if (res?.success) {
        setPendingSummary(res);
      }
    } catch {
      // keep existing counts
    } finally {
      setPendingLoading(false);
    }
  };

  useEffect(() => {
    fetchPending();
    const interval = setInterval(fetchPending, 30000);
    window.addEventListener('aiims:evaluator-pending-updated', fetchPending);
    return () => {
      clearInterval(interval);
      window.removeEventListener('aiims:evaluator-pending-updated', fetchPending);
    };
  }, []);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowPendingDropdown(false);
      }
    };
    if (showPendingDropdown) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showPendingDropdown]);

  const lower = currentPath.toLowerCase();
  const params = new URLSearchParams(lower.includes('?') ? lower.split('?')[1] : '');
  const tabParam = params.get('tab') || '';
  const modParam = (params.get('module') || '').toUpperCase();

  let sectionLabel = 'Evaluator Dashboard';
  if (lower.startsWith('/staff/review/')) sectionLabel = 'Submission Evaluation';
  else if (lower.startsWith('/staff/learner/')) sectionLabel = 'Student Submission History';
  else if (tabParam === 'users' || lower.startsWith('/staff/users'))
    sectionLabel = 'Students Directory';
  else if (tabParam === 'history' || lower.startsWith('/staff/history'))
    sectionLabel = 'Review History';
  else if (tabParam === 'notifications') sectionLabel = 'Notifications';
  else if (tabParam === 'prompts' && modParam === 'CLARITY') sectionLabel = 'Clarity Reviews';
  else if (tabParam === 'prompts' && modParam === 'FOCUS') sectionLabel = 'Focus Reviews';
  else if (tabParam === 'prompts' || lower.startsWith('/staff/prompts'))
    sectionLabel = 'Pending Reviews';

  const handleLogout = async () => {
    await logout();
    window.location.href = '/login';
  };

  return (
    <header
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 30,
        backgroundColor: 'var(--aiims-bg-card, #ffffff)',
        borderBottom: '1px solid var(--aiims-border-subtle, #e2e8f0)',
        height: 64,
        padding: '0 24px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          fontSize: 13,
          color: 'var(--aiims-text-secondary, #64748b)',
        }}
      >
        <span>Evaluator Portal</span>
        <ChevronRight size={14} />
        <span style={{ fontWeight: 750, color: 'var(--aiims-text-heading, #0f172a)' }}>
          {sectionLabel}
        </span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <Badge variant="success">Evaluator</Badge>

        {user?.name && (
          <span
            style={{
              fontSize: 13,
              fontWeight: 700,
              color: 'var(--aiims-text-heading, #0f172a)',
            }}
          >
            {user.name}
          </span>
        )}

        {/* Pending Notifications Dropdown */}
        <div ref={dropdownRef} style={{ position: 'relative' }}>
          <button
            type="button"
            onClick={() => {
              setShowPendingDropdown((prev) => !prev);
              if (!showPendingDropdown) fetchPending();
            }}
            title="Pending Reviews Notifications"
            style={{
              position: 'relative',
              width: 36,
              height: 36,
              borderRadius: 8,
              border: '1px solid var(--aiims-border-subtle, #e2e8f0)',
              backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
              color: 'var(--aiims-text-secondary, #64748b)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <Bell size={16} />
            {pendingSummary.totalPending > 0 && (
              <span
                style={{
                  position: 'absolute',
                  top: -5,
                  right: -5,
                  backgroundColor: '#f59e0b',
                  color: '#ffffff',
                  fontSize: 10,
                  fontWeight: 800,
                  borderRadius: 10,
                  minWidth: 18,
                  height: 18,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '0 4px',
                }}
              >
                {pendingSummary.totalPending}
              </span>
            )}
          </button>

          {showPendingDropdown && (
            <div
              style={{
                position: 'absolute',
                top: 44,
                right: 0,
                width: 340,
                backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                border: '1px solid var(--aiims-border-card, #e2e8f0)',
                borderRadius: 12,
                boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.15)',
                zIndex: 1000,
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  padding: '12px 16px',
                  borderBottom: '1px solid var(--aiims-border-subtle, #e2e8f0)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <div style={{ fontSize: 13, fontWeight: 800 }}>
                  Pending Reviews ({pendingSummary.totalPending})
                </div>
                <button
                  type="button"
                  onClick={fetchPending}
                  style={{ background: 'none', border: 'none', cursor: 'pointer' }}
                >
                  <RefreshCw size={13} className={pendingLoading ? 'aiims-spin' : ''} />
                </button>
              </div>
              <div
                style={{
                  display: 'flex',
                  gap: 8,
                  padding: '10px 16px',
                  borderBottom: '1px solid var(--aiims-border-subtle, #f1f5f9)',
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setShowPendingDropdown(false);
                    onNavigate('/staff/queue?tab=prompts&status=pending&module=CLARITY');
                  }}
                  style={{
                    padding: '4px 10px',
                    borderRadius: 8,
                    fontSize: 11,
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
                    borderRadius: 8,
                    fontSize: 11,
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
              <div style={{ maxHeight: 320, overflowY: 'auto' }}>
                {pendingSummary.learnersWithPending &&
                  pendingSummary.learnersWithPending.length > 0 && (
                    <div
                      style={{
                        padding: '8px 16px',
                        borderBottom: '1px solid var(--aiims-border-subtle, #f1f5f9)',
                        backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
                      }}
                    >
                      <div
                        style={{
                          fontSize: 10.5,
                          fontWeight: 800,
                          textTransform: 'uppercase',
                          color: '#64748b',
                          marginBottom: 6,
                        }}
                      >
                        Student-Wise Pending
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        {pendingSummary.learnersWithPending.slice(0, 5).map((lr) => (
                          <button
                            key={lr.learnerId}
                            type="button"
                            onClick={() => {
                              setShowPendingDropdown(false);
                              onNavigate(
                                lr.latestPendingSubmissionId
                                  ? `/staff/review/${lr.latestPendingSubmissionId}`
                                  : `/staff/learner/${lr.learnerId}`
                              );
                            }}
                            style={{
                              width: '100%',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              padding: '5px 8px',
                              borderRadius: 6,
                              border: '1px solid var(--aiims-border-subtle, #e2e8f0)',
                              backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                              cursor: 'pointer',
                              textAlign: 'left',
                              fontSize: 11.5,
                            }}
                          >
                            <span
                              style={{
                                fontWeight: 700,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {lr.learnerName}
                            </span>
                            <span
                              style={{
                                fontWeight: 800,
                                color: '#d97706',
                                flexShrink: 0,
                                marginLeft: 8,
                              }}
                            >
                              {lr.pendingCount} pending (C:{lr.clarityPending} · F:{lr.focusPending}
                              )
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                {pendingSummary.totalPending === 0 ? (
                  <div
                    style={{ padding: 20, textAlign: 'center', fontSize: 12.5, color: '#64748b' }}
                  >
                    <CheckCircle size={20} color="#10b981" style={{ margin: '0 auto 6px' }} />
                    No pending evaluations!
                  </div>
                ) : (
                  (pendingSummary.recentPendingSubmissions || []).slice(0, 6).map((sub: any) => (
                    <button
                      key={sub.id}
                      type="button"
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
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ minWidth: 0, marginRight: 8 }}>
                        <div
                          style={{
                            fontSize: 12.5,
                            fontWeight: 700,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {sub.taskTitle || sub.taskId}
                        </div>
                        <div style={{ fontSize: 11, color: '#64748b' }}>
                          {sub.learnerName} • {sub.module}
                        </div>
                      </div>
                      <ArrowRight size={13} color="#0284c7" />
                    </button>
                  ))
                )}
              </div>
              <div
                style={{
                  padding: '8px 16px',
                  borderTop: '1px solid var(--aiims-border-subtle, #e2e8f0)',
                  textAlign: 'center',
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setShowPendingDropdown(false);
                    onNavigate('/staff/queue?tab=notifications');
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#0284c7',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Open All Notifications →
                </button>
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={toggleTheme}
          title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          style={{
            width: 36,
            height: 36,
            borderRadius: 8,
            border: '1px solid var(--aiims-border-subtle, #e2e8f0)',
            backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
            color: 'var(--aiims-text-secondary, #64748b)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          {isDark ? <Sun size={16} /> : <Moon size={16} />}
        </button>

        <button
          type="button"
          onClick={handleLogout}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '7px 12px',
            borderRadius: 8,
            border: '1px solid rgba(239, 68, 68, 0.25)',
            backgroundColor: 'rgba(239, 68, 68, 0.06)',
            color: '#dc2626',
            fontWeight: 700,
            fontSize: 12.5,
            cursor: 'pointer',
          }}
        >
          <LogOut size={14} />
          Sign Out
        </button>
      </div>
    </header>
  );
};
