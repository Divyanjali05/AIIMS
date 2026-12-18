import React, { useState, useEffect } from 'react';
import {
  LayoutDashboard,
  Users,
  Clock,
  FileText,
  Compass,
  Target,
  History,
  Bell,
  LogOut,
  Menu,
  UserCheck,
} from 'lucide-react';
import { useLearner } from '../../context/LearnerContext';
import { usePendingSummary } from '../../services/pendingSummaryStore';
import { AppLink } from '../common/AppLink';
import { getEvaluatorSection } from '../../utils/evaluatorRoutes';

const NARROW_SCREEN = '(max-width: 1023px)';

interface EvaluatorSidebarProps {
  currentPath: string;
  onNavigate: (path: string) => void;
  /** Whether the drawer is open on small screens, where the sidebar covers the page. */
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const EvaluatorSidebar: React.FC<EvaluatorSidebarProps> = ({
  currentPath,
  onNavigate,
  mobileOpen,
  onCloseMobile,
}) => {
  const { state, logout } = useLearner();
  const user = state?.profile;
  // Below 1024px the full sidebar leaves too little room for the tables, so it starts collapsed
  const [collapsedOnDesktop, setCollapsed] = useState(
    () => window.matchMedia(NARROW_SCREEN).matches
  );
  const collapsed = collapsedOnDesktop && !mobileOpen;
  const { summary } = usePendingSummary();

  useEffect(() => {
    const query = window.matchMedia(NARROW_SCREEN);
    const followWidth = () => setCollapsed(query.matches);
    query.addEventListener('change', followWidth);
    return () => query.removeEventListener('change', followWidth);
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    const closeOnEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [mobileOpen, onCloseMobile]);

  const { navId } = getEvaluatorSection(currentPath);

  const navItems = [
    {
      id: 'dashboard',
      label: 'Evaluator Dashboard',
      icon: LayoutDashboard,
      path: '/staff/queue?tab=dashboard',
    },
    {
      id: 'users',
      label: 'Students',
      icon: Users,
      path: '/staff/queue?tab=users',
    },
    {
      id: 'pending',
      label: 'Pending Reviews',
      icon: Clock,
      path: '/staff/queue?tab=prompts&status=pending',
      badge: summary?.totalPending || undefined,
    },
    {
      id: 'submissions',
      label: 'All Submissions',
      icon: FileText,
      path: '/staff/queue?tab=prompts',
    },
    {
      id: 'clarity',
      label: 'Clarity Reviews',
      icon: Compass,
      path: '/staff/queue?tab=prompts&module=CLARITY',
      badge: summary?.clarityPending || undefined,
    },
    {
      id: 'focus',
      label: 'Focus Reviews',
      icon: Target,
      path: '/staff/queue?tab=prompts&module=FOCUS',
      badge: summary?.focusPending || undefined,
    },
    {
      id: 'history',
      label: 'Review History',
      icon: History,
      path: '/staff/queue?tab=history',
    },
    {
      id: 'notifications',
      label: 'Notifications',
      icon: Bell,
      path: '/staff/queue?tab=notifications',
      badge: summary?.totalPending || undefined,
    },
  ];

  const handleLogout = async () => {
    await logout();
    window.location.href = '/staff/login';
  };

  return (
    <>
      <aside
        aria-label="Evaluator navigation"
        className={`aiims-admin-sidebar${mobileOpen ? ' is-open' : ''}`}
        style={{
          width: collapsed ? 72 : 252,
          backgroundColor: 'var(--aiims-bg-card, #ffffff)',
          borderRight: '1px solid var(--aiims-border-subtle, #e2e8f0)',
          display: 'flex',
          flexDirection: 'column',
          position: 'sticky',
          top: 0,
          height: '100vh',
          flexShrink: 0,
          transition: 'width 0.2s ease',
          zIndex: 40,
        }}
      >
        {/* Evaluator Brand Header */}
        <div
          style={{
            padding: collapsed ? '18px 12px' : '18px 18px',
            borderBottom: '1px solid var(--aiims-border-subtle, #e2e8f0)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: collapsed ? 'center' : 'space-between',
            gap: 10,
          }}
        >
          <AppLink
            href="/staff/queue?tab=dashboard"
            onNavigate={onNavigate}
            aria-label="AIIMS Evaluator dashboard"
            style={{ display: 'flex', alignItems: 'center', gap: 10 }}
          >
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 9,
                backgroundColor: '#0284c7',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <UserCheck size={18} />
            </div>
            {!collapsed && (
              <div>
                <div
                  style={{
                    fontWeight: 800,
                    fontSize: 15,
                    color: 'var(--aiims-text-heading, #0f172a)',
                    letterSpacing: '-0.2px',
                  }}
                >
                  AIIMS <span style={{ color: '#0284c7' }}>Evaluator</span>
                </div>
                <div
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    letterSpacing: '0.5px',
                    color: 'var(--aiims-text-muted, #64748b)',
                  }}
                >
                  Review &amp; Scoring Desk
                </div>
              </div>
            )}
          </AppLink>
          {!collapsed && (
            <button
              type="button"
              onClick={() => (mobileOpen ? onCloseMobile() : setCollapsed(true))}
              title={mobileOpen ? 'Close navigation menu' : 'Collapse Sidebar'}
              aria-label={mobileOpen ? 'Close navigation menu' : 'Collapse Sidebar'}
              style={{
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                color: 'var(--aiims-text-secondary, #64748b)',
                padding: 4,
              }}
            >
              <Menu size={17} />
            </button>
          )}
        </div>

        {collapsed && (
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            title="Expand Sidebar"
            aria-label="Expand Sidebar"
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--aiims-text-secondary, #64748b)',
              padding: '10px 0 4px',
              margin: '0 auto',
            }}
          >
            <Menu size={18} />
          </button>
        )}

        {/* Navigation Links */}
        <nav
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '14px 10px',
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
          }}
        >
          {!collapsed && (
            <div
              style={{
                fontSize: 10.5,
                fontWeight: 800,
                textTransform: 'uppercase',
                letterSpacing: '0.6px',
                color: 'var(--aiims-text-muted, #94a3b8)',
                padding: '2px 10px 6px',
              }}
            >
              Evaluation Workspace
            </div>
          )}
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = item.id === navId;
            return (
              <AppLink
                key={item.id}
                href={item.path}
                onNavigate={onNavigate}
                title={item.label}
                aria-label={item.badge ? `${item.label}, ${item.badge} pending` : item.label}
                aria-current={active ? 'page' : undefined}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: collapsed ? 'center' : 'space-between',
                  gap: 10,
                  padding: collapsed ? '10px' : '9px 12px',
                  borderRadius: 9,
                  border: 'none',
                  backgroundColor: active ? 'rgba(2, 132, 199, 0.12)' : 'transparent',
                  color: active
                    ? 'var(--aiims-token-sky-accent, #0284c7)'
                    : 'var(--aiims-text-secondary, #475569)',
                  fontWeight: active ? 750 : 600,
                  fontSize: 13,
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Icon size={17} style={{ flexShrink: 0 }} />
                  {!collapsed && <span>{item.label}</span>}
                </span>
                {!collapsed && typeof item.badge === 'number' && (
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 800,
                      padding: '1px 7px',
                      borderRadius: 999,
                      backgroundColor: active
                        ? '#0284c7'
                        : 'var(--aiims-token-sunshine-bg, #fef3c7)',
                      color: active ? '#ffffff' : 'var(--aiims-token-sunshine-text, #b45309)',
                    }}
                  >
                    {item.badge}
                  </span>
                )}
              </AppLink>
            );
          })}
        </nav>

        {/* Footer: signed-in account and Sign Out */}
        <div
          style={{
            padding: 12,
            borderTop: '1px solid var(--aiims-border-subtle, #e2e8f0)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          {!collapsed && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 16,
                  backgroundColor: 'rgba(2, 132, 199, 0.14)',
                  color: '#0284c7',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 800,
                  fontSize: 13,
                  flexShrink: 0,
                }}
              >
                {user?.name ? user.name.charAt(0).toUpperCase() : 'E'}
              </div>
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontSize: 12.5,
                    fontWeight: 700,
                    color: 'var(--aiims-text-heading, #0f172a)',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {user?.name || 'Evaluator'}
                </div>
                <div
                  style={{
                    fontSize: 11,
                    color: 'var(--aiims-text-muted, #64748b)',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {user?.email || 'evaluator'}
                </div>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={handleLogout}
            title="Sign Out"
            aria-label="Sign Out"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              width: '100%',
              padding: '8px 10px',
              borderRadius: 8,
              border: '1px solid var(--aiims-border-subtle, #e2e8f0)',
              backgroundColor: 'rgba(239, 68, 68, 0.06)',
              color: 'var(--aiims-token-coral-accent, #dc2626)',
              fontWeight: 700,
              fontSize: 12.5,
              cursor: 'pointer',
            }}
          >
            <LogOut size={14} />
            {!collapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>
      <button
        type="button"
        className="aiims-admin-sidebar-backdrop"
        aria-label="Close navigation menu"
        onClick={onCloseMobile}
      />
    </>
  );
};
