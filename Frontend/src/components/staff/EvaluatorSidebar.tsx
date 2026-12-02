import React, { useState, useEffect } from 'react';
import {
  LayoutDashboard,
  Users,
  Clock,
  Compass,
  Target,
  History,
  Bell,
  LogOut,
  Menu,
  UserCheck,
} from 'lucide-react';
import { useLearner } from '../../context/LearnerContext';
import { apiClient } from '../../api/client';
import { PendingSummaryResponse } from '../../types';

interface EvaluatorSidebarProps {
  currentPath: string;
  onNavigate: (path: string) => void;
}

export const EvaluatorSidebar: React.FC<EvaluatorSidebarProps> = ({
  currentPath,
  onNavigate,
}) => {
  const { state, logout } = useLearner();
  const user = state?.profile;
  const [collapsed, setCollapsed] = useState(false);
  const [pendingSummary, setPendingSummary] = useState<PendingSummaryResponse>({
    success: true,
    totalPending: 0,
    clarityPending: 0,
    focusPending: 0,
    learnersWithPending: [],
    recentPendingSubmissions: [],
  });

  useEffect(() => {
    let mounted = true;
    const loadSummary = () => {
      apiClient
        .getPendingSummary()
        .then((res) => {
          if (mounted && res?.success) {
            setPendingSummary(res);
          }
        })
        .catch(() => {});
    };
    loadSummary();
    window.addEventListener('aiims:evaluator-pending-updated', loadSummary);
    return () => {
      mounted = false;
      window.removeEventListener('aiims:evaluator-pending-updated', loadSummary);
    };
  }, []);

  const lower = currentPath.toLowerCase();
  const urlParams = new URLSearchParams(lower.includes('?') ? lower.split('?')[1] : '');
  const tabParam = urlParams.get('tab') || '';
  const statusParam = urlParams.get('status') || '';
  const modParam = (urlParams.get('module') || '').toUpperCase();

  const navItems = [
    {
      id: 'dashboard',
      label: 'Evaluator Dashboard',
      icon: LayoutDashboard,
      path: '/staff/queue?tab=dashboard',
      active:
        tabParam === 'dashboard' ||
        lower.startsWith('/staff/dashboard') ||
        (lower === '/staff/queue' && !tabParam),
    },
    {
      id: 'users',
      label: 'Students',
      icon: Users,
      path: '/staff/queue?tab=users',
      active:
        tabParam === 'users' ||
        lower.startsWith('/staff/users') ||
        lower.startsWith('/staff/learner'),
    },
    {
      id: 'pending',
      label: 'Pending Reviews',
      icon: Clock,
      path: '/staff/queue?tab=prompts&status=pending',
      badge: pendingSummary.totalPending > 0 ? pendingSummary.totalPending : undefined,
      active:
        (tabParam === 'prompts' || lower.startsWith('/staff/prompts') || lower.startsWith('/staff/review')) &&
        modParam !== 'CLARITY' &&
        modParam !== 'FOCUS',
    },
    {
      id: 'clarity',
      label: 'Clarity Reviews',
      icon: Compass,
      path: '/staff/queue?tab=prompts&module=CLARITY',
      badge: pendingSummary.clarityPending > 0 ? pendingSummary.clarityPending : undefined,
      active: tabParam === 'prompts' && modParam === 'CLARITY',
    },
    {
      id: 'focus',
      label: 'Focus Reviews',
      icon: Target,
      path: '/staff/queue?tab=prompts&module=FOCUS',
      badge: pendingSummary.focusPending > 0 ? pendingSummary.focusPending : undefined,
      active: tabParam === 'prompts' && modParam === 'FOCUS',
    },
    {
      id: 'history',
      label: 'Review History',
      icon: History,
      path: '/staff/queue?tab=history',
      active: tabParam === 'history' || lower.startsWith('/staff/history'),
    },
    {
      id: 'notifications',
      label: 'Notifications',
      icon: Bell,
      path: '/staff/queue?tab=notifications',
      badge: pendingSummary.totalPending > 0 ? pendingSummary.totalPending : undefined,
      active: tabParam === 'notifications',
    },
  ];

  // Keep statusParam referenced cleanly if needed for highlighting pending sub-tab
  void statusParam;

  const handleLogout = async () => {
    await logout();
    window.location.href = '/login';
  };

  return (
    <aside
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
        <div
          onClick={() => onNavigate('/staff/queue?tab=dashboard')}
          style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}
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
        </div>
        {!collapsed && (
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            title="Collapse Sidebar"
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
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.path)}
              title={item.label}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: collapsed ? 'center' : 'space-between',
                gap: 10,
                padding: collapsed ? '10px' : '9px 12px',
                borderRadius: 9,
                border: 'none',
                backgroundColor: item.active ? 'rgba(2, 132, 199, 0.12)' : 'transparent',
                color: item.active ? '#0284c7' : 'var(--aiims-text-secondary, #475569)',
                fontWeight: item.active ? 750 : 600,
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
                    backgroundColor: item.active ? '#0284c7' : '#fef3c7',
                    color: item.active ? '#ffffff' : '#b45309',
                  }}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Footer: My Profile / Logout */}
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
          title="My Profile / Logout"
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
            color: '#dc2626',
            fontWeight: 700,
            fontSize: 12.5,
            cursor: 'pointer',
          }}
        >
          <LogOut size={14} />
          {!collapsed && <span>My Profile / Logout</span>}
        </button>
      </div>
    </aside>
  );
};
