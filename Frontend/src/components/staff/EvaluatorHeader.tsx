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
  Menu,
} from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { useLearner } from '../../context/LearnerContext';
import { usePendingSummary } from '../../services/pendingSummaryStore';
import { AppLink } from '../common/AppLink';
import { Badge } from '../common/Badge';
import { StaffLoadError } from './StaffLoadError';
import { getEvaluatorSection } from '../../utils/evaluatorRoutes';

interface EvaluatorHeaderProps {
  currentPath: string;
  onNavigate: (path: string) => void;
  /** Opens the navigation drawer on small screens. */
  onOpenMenu: () => void;
  menuOpen: boolean;
}

export const EvaluatorHeader: React.FC<EvaluatorHeaderProps> = ({
  currentPath,
  onNavigate,
  onOpenMenu,
  menuOpen,
}) => {
  const { isDark, toggleTheme } = useTheme();
  const { state, logout } = useLearner();
  const user = state?.profile;

  const [showPendingDropdown, setShowPendingDropdown] = useState(false);
  const { summary, error, loading: pendingLoading, refresh: fetchPending } = usePendingSummary();
  const pendingLabel = summary ? String(summary.totalPending) : error ? '—' : '…';
  const dropdownRef = useRef<HTMLDivElement>(null);
  const bellRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowPendingDropdown(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setShowPendingDropdown(false);
      bellRef.current?.focus();
    };
    if (showPendingDropdown) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleEscape);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [showPendingDropdown]);

  const sectionLabel = getEvaluatorSection(currentPath).label;

  const handleLogout = async () => {
    await logout();
    window.location.href = '/staff/login';
  };

  const openFromPanel = (path: string) => {
    setShowPendingDropdown(false);
    onNavigate(path);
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
        padding: '0 clamp(12px, 3vw, 24px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          fontSize: 13,
          minWidth: 0,
          color: 'var(--aiims-text-secondary, #64748b)',
        }}
      >
        <button
          type="button"
          className="aiims-staff-menu-btn"
          onClick={onOpenMenu}
          aria-label="Open navigation menu"
          aria-expanded={menuOpen}
          style={{
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            color: 'inherit',
            padding: 4,
            display: 'flex',
          }}
        >
          <Menu size={20} />
        </button>
        <span className="aiims-staff-header-extra" style={{ whiteSpace: 'nowrap' }}>
          Evaluator Portal
        </span>
        <ChevronRight
          size={14}
          className="aiims-staff-header-extra"
          style={{ flexShrink: 0 }}
          aria-hidden="true"
        />
        <span
          style={{
            fontWeight: 750,
            color: 'var(--aiims-text-heading, #0f172a)',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {sectionLabel}
        </span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexShrink: 0 }}>
        <span className="aiims-staff-header-extra">
          <Badge variant="success">Evaluator</Badge>
        </span>

        {user?.name && (
          <span
            className="aiims-staff-header-extra"
            title={user.name}
            style={{
              maxWidth: 180,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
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
            ref={bellRef}
            type="button"
            aria-label={`Pending review notifications: ${summary ? summary.totalPending : 'not available'}`}
            aria-expanded={showPendingDropdown}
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
            {summary !== null && summary.totalPending > 0 && (
              <span
                style={{
                  position: 'absolute',
                  top: -5,
                  right: -5,
                  backgroundColor: '#b45309',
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
                {summary.totalPending}
              </span>
            )}
          </button>

          {showPendingDropdown && (
            <div
              className="aiims-staff-bell-panel"
              role="region"
              aria-label="Pending reviews"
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
                  Pending Reviews ({pendingLabel})
                </div>
                <button
                  type="button"
                  onClick={fetchPending}
                  aria-label="Refresh pending reviews"
                  style={{
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--aiims-text-secondary, #64748b)',
                  }}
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
                <AppLink
                  href="/staff/queue?tab=prompts&status=pending&module=CLARITY"
                  onNavigate={openFromPanel}
                  style={{
                    padding: '4px 10px',
                    borderRadius: 8,
                    fontSize: 11,
                    fontWeight: 700,
                    backgroundColor: 'var(--aiims-token-sky-bg, #f0f9ff)',
                    color: 'var(--aiims-token-sky-text, #0369a1)',
                    border: '1px solid var(--aiims-token-sky-border, #bae6fd)',
                    cursor: 'pointer',
                  }}
                >
                  Clarity: {summary?.clarityPending ?? pendingLabel}
                </AppLink>
                <AppLink
                  href="/staff/queue?tab=prompts&status=pending&module=FOCUS"
                  onNavigate={openFromPanel}
                  style={{
                    padding: '4px 10px',
                    borderRadius: 8,
                    fontSize: 11,
                    fontWeight: 700,
                    backgroundColor: 'var(--aiims-token-lavender-bg, #f5f3ff)',
                    color: 'var(--aiims-token-lavender-text, #5b21b6)',
                    border: '1px solid var(--aiims-token-lavender-border, #ddd6fe)',
                    cursor: 'pointer',
                  }}
                >
                  Focus: {summary?.focusPending ?? pendingLabel}
                </AppLink>
              </div>
              <div style={{ maxHeight: 320, overflowY: 'auto' }}>
                {error && (
                  <StaffLoadError
                    message={error}
                    onRetry={fetchPending}
                    loading={pendingLoading}
                    stale={summary !== null}
                  />
                )}
                {summary?.learnersWithPending && summary.learnersWithPending.length > 0 && (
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
                        color: 'var(--aiims-text-secondary, #64748b)',
                        marginBottom: 6,
                      }}
                    >
                      Student-Wise Pending
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {summary.learnersWithPending.slice(0, 5).map((lr) => (
                        <AppLink
                          key={lr.learnerId}
                          href={
                            lr.latestPendingSubmissionId
                              ? `/staff/review/${lr.latestPendingSubmissionId}`
                              : `/staff/learner/${lr.learnerId}`
                          }
                          onNavigate={openFromPanel}
                          style={{
                            color: 'var(--aiims-text-heading, #0f172a)',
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
                              color: 'var(--aiims-token-sunshine-accent, #d97706)',
                              flexShrink: 0,
                              marginLeft: 8,
                            }}
                          >
                            {lr.pendingCount} pending (C:{lr.clarityPending} · F:{lr.focusPending})
                          </span>
                        </AppLink>
                      ))}
                    </div>
                  </div>
                )}

                {!summary ? (
                  !error && (
                    <div
                      style={{
                        padding: 20,
                        textAlign: 'center',
                        fontSize: 12.5,
                        color: 'var(--aiims-text-secondary, #64748b)',
                      }}
                    >
                      Loading pending reviews...
                    </div>
                  )
                ) : summary.totalPending === 0 ? (
                  <div
                    style={{
                      padding: 20,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 8,
                      fontSize: 12.5,
                      color: 'var(--aiims-text-secondary, #64748b)',
                    }}
                  >
                    <CheckCircle
                      size={18}
                      color="var(--aiims-token-mint-accent, #059669)"
                      style={{ flexShrink: 0 }}
                      aria-hidden="true"
                    />
                    No pending evaluations!
                  </div>
                ) : (
                  (summary.recentPendingSubmissions || []).slice(0, 6).map((sub: any) => (
                    <AppLink
                      key={sub.id}
                      href={`/staff/review/${sub.id}`}
                      onNavigate={openFromPanel}
                      style={{
                        color: 'var(--aiims-text-heading, #0f172a)',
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
                        <div
                          style={{ fontSize: 11, color: 'var(--aiims-text-secondary, #64748b)' }}
                        >
                          {sub.learnerName} • {sub.module}
                        </div>
                      </div>
                      <ArrowRight size={13} color="#0284c7" />
                    </AppLink>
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
                <AppLink
                  href="/staff/queue?tab=notifications"
                  onNavigate={openFromPanel}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--aiims-token-sky-accent, #0284c7)',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Open All Notifications →
                </AppLink>
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={toggleTheme}
          title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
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
          aria-label="Sign Out"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            minHeight: 36,
            whiteSpace: 'nowrap',
            padding: '7px 12px',
            borderRadius: 8,
            border: '1px solid rgba(239, 68, 68, 0.25)',
            backgroundColor: 'rgba(239, 68, 68, 0.06)',
            color: 'var(--aiims-token-coral-accent, #dc2626)',
            fontWeight: 700,
            fontSize: 12.5,
            cursor: 'pointer',
          }}
        >
          <LogOut size={14} />
          <span className="aiims-admin-wide-only">Sign Out</span>
        </button>
      </div>
    </header>
  );
};
