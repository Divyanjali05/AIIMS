import React, { useState, useEffect } from 'react';
import {
  Users,
  CheckCircle2,
  AlertCircle,
  Plus,
  RefreshCw,
  Search,
  BookOpen,
  BarChart3,
  ShieldCheck,
  Trash2,
  Edit2,
  FileText,
  Award,
  Coins,
  Menu,
  X,
  Sun,
  Moon,
  Layers,
  Wrench,
  Megaphone,
  Shield,
  UserCheck,
  History,
  ArrowLeft,
  ChevronRight,
  ExternalLink,
  SlidersHorizontal,
  Activity,
  LogOut,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { EvaluatorItem, TaskItem, AuditLogItem, AdminSummaryMetrics } from '../../types';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { ToolReportsQAView } from './ToolReportsQAView';
import { AdminSubmissionsReviewView } from './AdminSubmissionsReviewView';
import { AdminRewardApprovalView } from './AdminRewardApprovalView';
import { AdminCreditEconomyView } from './AdminCreditEconomyView';
import { AdminOverviewDashboardView } from './AdminOverviewDashboardView';
import { AdminLearnersView } from './AdminLearnersView';
import { AdminToolsManagementView } from './AdminToolsManagementView';
import { AdminModulesOverviewView } from './AdminModulesOverviewView';
import { AdminNotificationsView } from './AdminNotificationsView';
import { AdminStaffRolesView } from './AdminStaffRolesView';
import { AdminQuestionBankView } from './AdminQuestionBankView';
import { AdminAssignmentsView } from './AdminAssignmentsView';
import { AdminFocusConfigView } from './AdminFocusConfigView';
import { AdminEvaluatorMonitoringView } from './AdminEvaluatorMonitoringView';
import { useTheme } from '../../context/ThemeContext';
import { useLearner } from '../../context/LearnerContext';

export type AdminTab =
  | 'overview'
  | 'learners'
  | 'submissions'
  | 'rewards'
  | 'creditConfig'
  | 'tools'
  | 'toolReports'
  | 'modules'
  | 'tasks'
  | 'questionBank'
  | 'assignments'
  | 'focusConfig'
  | 'evaluatorMonitor'
  | 'notifications'
  | 'staff'
  | 'evaluators'
  | 'audit'
  | 'reports';

export const AdminDashboardScreen: React.FC = () => {
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [globalSearch, setGlobalSearch] = useState('');

  const { theme, toggleTheme, isDarkMode } = useTheme();
  const { state } = useLearner();
  const currentUser = state?.profile;

  // 1. Reports Data
  const [reports, setReports] = useState<AdminSummaryMetrics | null>(null);

  // 2. Evaluators Data
  const [evaluators, setEvaluators] = useState<EvaluatorItem[]>([]);
  const [showCreateEvalModal, setShowCreateEvalModal] = useState(false);
  const [evalName, setEvalName] = useState('');
  const [evalEmail, setEvalEmail] = useState('');
  const [evalTempPassword, setEvalTempPassword] = useState('');
  const [createdInviteInfo, setCreatedInviteInfo] = useState<{
    temporaryPassword?: string;
    setPasswordUrl?: string;
  } | null>(null);

  // 3. Tasks Data
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [showTaskModal, setShowTaskModal] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [taskFormId, setTaskFormId] = useState('');
  const [taskFormTitle, setTaskFormTitle] = useState('');
  const [taskFormDesc, setTaskFormDesc] = useState('');
  const [taskFormCategory, setTaskFormCategory] = useState('General AI');
  const [taskFormLevel, setTaskFormLevel] = useState(1);

  // 4. Audit Logs Data
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [auditFilterAction, setAuditFilterAction] = useState('ALL');
  const [auditSearchQuery, setAuditSearchQuery] = useState('');

  // Fetch data depending on active tab
  const fetchData = async () => {
    setLoading(true);
    setErrorBanner(null);
    try {
      if (activeTab === 'reports') {
        const res = await apiClient.getAdminSummaryReport();
        if (res && res.success && res.summary) {
          setReports(res.summary);
        }
      } else if (activeTab === 'evaluators') {
        const res = await apiClient.getEvaluators();
        if (res && res.success && Array.isArray(res.evaluators)) {
          setEvaluators(res.evaluators);
        }
      } else if (activeTab === 'tasks') {
        const res = await apiClient.getAdminTasks();
        if (res && res.success && Array.isArray(res.tasks)) {
          setTasks(res.tasks);
        }
      } else if (activeTab === 'audit') {
        const res = await apiClient.getAdminAuditLogs({ limit: 100 });
        if (res && res.success && Array.isArray(res.auditLogs)) {
          setAuditLogs(res.auditLogs);
        }
      }
    } catch (err: any) {
      setErrorBanner(err.message || 'Failed to fetch admin data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [activeTab]);

  // Evaluator Actions
  const handleCreateEvaluator = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evalName.trim() || !evalEmail.trim()) {
      setErrorBanner('Name and email are required.');
      return;
    }

    try {
      const res = await apiClient.createEvaluator({
        name: evalName.trim(),
        email: evalEmail.trim(),
        password: evalTempPassword.trim() || undefined,
      });

      if (res && res.success) {
        setSuccessBanner(`Evaluator ${res.evaluator?.name} invited successfully!`);
        setCreatedInviteInfo(res.invite || null);
        setEvalName('');
        setEvalEmail('');
        setEvalTempPassword('');
        const updated = await apiClient.getEvaluators();
        if (updated?.evaluators) setEvaluators(updated.evaluators);
      } else {
        setErrorBanner(res?.error || 'Failed to create evaluator.');
      }
    } catch (err: any) {
      setErrorBanner(err.message || 'Failed to create evaluator.');
    }
  };

  const handleToggleEvaluatorStatus = async (evaluator: EvaluatorItem) => {
    const evalId = evaluator.id || evaluator._id;
    if (!evalId) return;
    try {
      const newStatus = !evaluator.isActive;
      const res = await apiClient.updateEvaluatorStatus(evalId, newStatus);
      if (res && res.success) {
        setSuccessBanner(`Evaluator status updated to ${newStatus ? 'Active' : 'Disabled'}.`);
        setEvaluators((prev) =>
          prev.map((e) => ((e.id || e._id) === evalId ? { ...e, isActive: newStatus } : e))
        );
      } else {
        setErrorBanner(res?.error || 'Failed to update evaluator status.');
      }
    } catch (err: any) {
      setErrorBanner(err.message || 'Failed to update evaluator status.');
    }
  };

  // Task Actions
  const openCreateTaskModal = () => {
    setEditingTaskId(null);
    setTaskFormId(`task-${Date.now().toString().slice(-4)}`);
    setTaskFormTitle('');
    setTaskFormDesc('');
    setTaskFormCategory('Prompt Engineering');
    setTaskFormLevel(1);
    setShowTaskModal(true);
  };

  const openEditTaskModal = (task: TaskItem) => {
    setEditingTaskId(task.taskId || task.id || task._id || null);
    setTaskFormId(task.taskId);
    setTaskFormTitle(task.title);
    setTaskFormDesc(task.description);
    setTaskFormCategory(task.category || 'General AI');
    setTaskFormLevel(task.level || 1);
    setShowTaskModal(true);
  };

  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskFormTitle.trim() || !taskFormDesc.trim()) {
      setErrorBanner('Title and description are required.');
      return;
    }

    try {
      if (editingTaskId) {
        const res = await apiClient.updateAdminTask(editingTaskId, {
          title: taskFormTitle.trim(),
          description: taskFormDesc.trim(),
          category: taskFormCategory,
          level: Number(taskFormLevel),
        });
        if (res && res.success) {
          setSuccessBanner('Task updated successfully.');
          setShowTaskModal(false);
          const updated = await apiClient.getAdminTasks();
          if (updated?.tasks) setTasks(updated.tasks);
        } else {
          setErrorBanner(res?.error || 'Failed to update task.');
        }
      } else {
        const res = await apiClient.createAdminTask({
          taskId: taskFormId.trim(),
          title: taskFormTitle.trim(),
          description: taskFormDesc.trim(),
          category: taskFormCategory,
          level: Number(taskFormLevel),
        });
        if (res && res.success) {
          setSuccessBanner('Task created successfully.');
          setShowTaskModal(false);
          const updated = await apiClient.getAdminTasks();
          if (updated?.tasks) setTasks(updated.tasks);
        } else {
          setErrorBanner(res?.error || 'Failed to create task.');
        }
      }
    } catch (err: any) {
      setErrorBanner(err.message || 'Failed to save task.');
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    if (!window.confirm(`Are you sure you want to delete task "${taskId}"?`)) return;
    try {
      const res = await apiClient.deleteAdminTask(taskId);
      if (res && res.success) {
        setSuccessBanner('Task deleted successfully.');
        setTasks((prev) =>
          prev.filter((t) => t.taskId !== taskId && t.id !== taskId && t._id !== taskId)
        );
      } else {
        setErrorBanner(res?.error || 'Failed to delete task.');
      }
    } catch (err: any) {
      setErrorBanner(err.message || 'Failed to delete task.');
    }
  };

  // Filtered Audit Logs
  const filteredAuditLogs = auditLogs.filter((log) => {
    if (auditFilterAction !== 'ALL' && log.action !== auditFilterAction) {
      return false;
    }
    if (auditSearchQuery.trim()) {
      const q = auditSearchQuery.toLowerCase();
      const matchActor = (log.actorName || '').toLowerCase().includes(q);
      const matchAction = (log.action || '').toLowerCase().includes(q);
      const matchTarget = (log.target || '').toLowerCase().includes(q);
      return matchActor || matchAction || matchTarget;
    }
    return true;
  });

  // Navigation Items Definition
  const navSections = [
    {
      title: 'Operations',
      items: [
        { id: 'overview', label: 'Executive Dashboard', icon: BarChart3 },
        { id: 'learners', label: 'Learner Management', icon: Users },
      ],
    },
    {
      title: 'Question Bank & Curriculum',
      items: [
        { id: 'questionBank', label: 'Question Bank (Clarity & Focus)', icon: BookOpen },
        { id: 'assignments', label: 'Assignments & Progression', icon: Users },
        { id: 'focusConfig', label: 'Focus Lab Timers', icon: SlidersHorizontal },
        { id: 'modules', label: '10 Learning Modules', icon: Layers },
        { id: 'tasks', label: 'Task Catalogue', icon: BookOpen },
      ],
    },
    {
      title: 'Submissions & Quality',
      items: [
        { id: 'submissions', label: 'Clarity & Focus Reviews', icon: FileText },
        { id: 'rewards', label: 'High-Score Rewards (>95%)', icon: Award },
      ],
    },
    {
      title: 'Ecosystem & Economy',
      items: [
        { id: 'creditConfig', label: 'AI Wallet & Ledger', icon: Coins },
        { id: 'tools', label: 'AI Tools (33 Domains)', icon: Wrench },
        { id: 'toolReports', label: 'Community Tool QA', icon: ShieldCheck },
      ],
    },
    {
      title: 'AI Intelligence & Evaluator',
      items: [{ id: 'evaluatorMonitor', label: 'AI Evaluator Telemetry', icon: Activity }],
    },
    {
      title: 'Governance & Security',
      items: [
        { id: 'notifications', label: 'Announcements', icon: Megaphone },
        { id: 'staff', label: 'Admin Users & RBAC', icon: Shield },
        { id: 'evaluators', label: 'Evaluator Panel', icon: UserCheck },
        { id: 'audit', label: 'System Audit Logs', icon: History },
      ],
    },
  ];

  return (
    <div
      style={{
        display: 'flex',
        minHeight: '100vh',
        backgroundColor: 'var(--bg-primary, #f8fafc)',
        color: 'var(--text-primary, #0f172a)',
        fontFamily: 'inherit',
      }}
    >
      {/* 1. Collapsible Responsive Sidebar */}
      <aside
        style={{
          width: sidebarOpen ? 260 : 72,
          backgroundColor: 'var(--surface-primary, #ffffff)',
          borderRight: '1px solid var(--border-color, #e2e8f0)',
          display: 'flex',
          flexDirection: 'column',
          transition: 'width 0.2s ease',
          zIndex: 40,
          position: 'sticky',
          top: 0,
          height: '100vh',
          boxSizing: 'border-box',
        }}
      >
        {/* Sidebar Brand Header */}
        <div
          style={{
            padding: sidebarOpen ? '20px 20px 16px' : '20px 12px 16px',
            borderBottom: '1px solid var(--border-color, #e2e8f0)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: sidebarOpen ? 'space-between' : 'center',
          }}
        >
          {sidebarOpen ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 8,
                  backgroundColor: 'var(--aiims-purple, #6366f1)',
                  color: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 800,
                  fontSize: 16,
                }}
              >
                A
              </div>
              <div>
                <div
                  style={{
                    fontWeight: 800,
                    fontSize: 16,
                    letterSpacing: -0.3,
                    color: 'var(--text-primary, #0f172a)',
                  }}
                >
                  AIIMS <span style={{ color: 'var(--aiims-purple, #6366f1)' }}>Admin</span>
                </div>
                <div
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    color: 'var(--text-secondary, #64748b)',
                    textTransform: 'uppercase',
                    letterSpacing: 0.5,
                  }}
                >
                  Enterprise Console
                </div>
              </div>
            </div>
          ) : (
            <div
              style={{
                width: 32,
                height: 32,
                borderRadius: 8,
                backgroundColor: 'var(--aiims-purple, #6366f1)',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 800,
                fontSize: 16,
              }}
            >
              A
            </div>
          )}

          <button
            onClick={() => setSidebarOpen(!sidebarOpen)}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--text-secondary, #64748b)',
              padding: 4,
              display: sidebarOpen ? 'block' : 'none',
            }}
            title={sidebarOpen ? 'Collapse Sidebar' : 'Expand Sidebar'}
          >
            <Menu size={18} />
          </button>
        </div>

        {/* Sidebar Nav Links */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '16px 12px',
            display: 'flex',
            flexDirection: 'column',
            gap: 18,
          }}
        >
          {navSections.map((sec, idx) => (
            <div key={idx}>
              {sidebarOpen && (
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    color: 'var(--text-secondary, #94a3b8)',
                    padding: '0 8px 6px',
                    letterSpacing: 0.5,
                  }}
                >
                  {sec.title}
                </div>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {sec.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => setActiveTab(item.id as AdminTab)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 12,
                        padding: sidebarOpen ? '9px 12px' : '9px',
                        justifyContent: sidebarOpen ? 'flex-start' : 'center',
                        borderRadius: 8,
                        border: 'none',
                        background: isActive ? 'rgba(99, 102, 241, 0.1)' : 'transparent',
                        color: isActive
                          ? 'var(--aiims-purple, #6366f1)'
                          : 'var(--text-secondary, #64748b)',
                        fontWeight: isActive ? 700 : 500,
                        fontSize: 13,
                        cursor: 'pointer',
                        textAlign: 'left',
                        transition: 'all 0.15s ease',
                      }}
                      title={item.label}
                    >
                      <Icon size={18} style={{ flexShrink: 0 }} />
                      {sidebarOpen && <span>{item.label}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* Sidebar Footer */}
        <div
          style={{
            padding: '16px 14px',
            borderTop: '1px solid var(--border-color, #e2e8f0)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: sidebarOpen ? 'space-between' : 'center',
          }}
        >
          {sidebarOpen ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 16,
                  backgroundColor: 'rgba(99, 102, 241, 0.15)',
                  color: 'var(--aiims-purple, #6366f1)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 700,
                  fontSize: 13,
                }}
              >
                {currentUser?.name ? currentUser.name.charAt(0).toUpperCase() : 'A'}
              </div>
              <div style={{ maxWidth: 140, overflow: 'hidden' }}>
                <div
                  style={{
                    fontSize: 13,
                    fontWeight: 700,
                    color: 'var(--text-primary, #0f172a)',
                    whiteSpace: 'nowrap',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {currentUser?.name || 'Administrator'}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary, #64748b)' }}>
                  {currentUser?.role === 'super_admin' ? 'Super Admin' : 'Admin'}
                </div>
              </div>
            </div>
          ) : (
            <div
              style={{
                width: 32,
                height: 32,
                borderRadius: 16,
                backgroundColor: 'rgba(99, 102, 241, 0.15)',
                color: 'var(--aiims-purple, #6366f1)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 700,
                fontSize: 13,
              }}
            >
              {currentUser?.name ? currentUser.name.charAt(0).toUpperCase() : 'A'}
            </div>
          )}
        </div>
      </aside>

      {/* 2. Main Content Canvas */}
      <div
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          minWidth: 0,
          overflowX: 'hidden',
        }}
      >
        {/* Top Navbar */}
        <header
          style={{
            height: 64,
            backgroundColor: 'var(--surface-primary, #ffffff)',
            borderBottom: '1px solid var(--border-color, #e2e8f0)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0 24px',
            position: 'sticky',
            top: 0,
            zIndex: 30,
          }}
        >
          {/* Left Title / Breadcrumbs */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            {!sidebarOpen && (
              <button
                onClick={() => setSidebarOpen(true)}
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--text-secondary, #64748b)',
                  padding: 4,
                }}
              >
                <Menu size={20} />
              </button>
            )}
            <div
              style={{
                fontSize: 13,
                color: 'var(--text-secondary, #64748b)',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <span>AIIMS Admin</span>
              <ChevronRight size={14} />
              <span style={{ fontWeight: 700, color: 'var(--text-primary, #0f172a)' }}>
                {activeTab.charAt(0).toUpperCase() + activeTab.slice(1)}
              </span>
            </div>
          </div>

          {/* Right Header Actions */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            {/* Dark/Light Theme Toggle */}
            <button
              onClick={toggleTheme}
              style={{
                width: 36,
                height: 36,
                borderRadius: 8,
                border: '1px solid var(--border-color, #e2e8f0)',
                background: 'var(--surface-primary, #ffffff)',
                color: 'var(--text-secondary, #64748b)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
              title={isDarkMode ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
            >
              {isDarkMode ? <Sun size={18} /> : <Moon size={18} />}
            </button>

            {/* Back to Learner Portal */}
            <a
              href="/home"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 13,
                fontWeight: 600,
                color: 'var(--aiims-purple, #6366f1)',
                textDecoration: 'none',
                padding: '6px 12px',
                borderRadius: 6,
                background: 'rgba(99, 102, 241, 0.08)',
              }}
            >
              <ArrowLeft size={14} />
              Learner Portal
            </a>
          </div>
        </header>

        {/* Feedback Banners */}
        {errorBanner && (
          <div
            style={{
              margin: '16px 24px 0',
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
              margin: '16px 24px 0',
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

        {/* Tab Content Views */}
        <main style={{ flex: 1, padding: 24 }}>
          {/* TAB: EXECUTIVE DASHBOARD */}
          {activeTab === 'overview' && (
            <AdminOverviewDashboardView onNavigateTab={(tab) => setActiveTab(tab as AdminTab)} />
          )}

          {/* TAB: LEARNERS MANAGEMENT */}
          {activeTab === 'learners' && <AdminLearnersView />}

          {/* TAB: SUBMISSIONS REVIEW */}
          {activeTab === 'submissions' && <AdminSubmissionsReviewView />}

          {/* TAB: REWARD APPROVALS */}
          {activeTab === 'rewards' && <AdminRewardApprovalView />}

          {/* TAB: CREDIT ECONOMY & WALLET */}
          {activeTab === 'creditConfig' && <AdminCreditEconomyView />}

          {/* TAB: AI TOOLS (33 DOMAINS) */}
          {activeTab === 'tools' && <AdminToolsManagementView />}

          {/* TAB: TOOL REPORTS QA */}
          {activeTab === 'toolReports' && <ToolReportsQAView />}

          {/* TAB: 10 LEARNING MODULES */}
          {activeTab === 'modules' && <AdminModulesOverviewView />}

          {/* TAB: QUESTION BANK (PHASE 1) */}
          {activeTab === 'questionBank' && <AdminQuestionBankView />}

          {/* TAB: ASSIGNMENTS & PROGRESSION (PHASE 2) */}
          {activeTab === 'assignments' && <AdminAssignmentsView />}

          {/* TAB: FOCUS LAB TIMERS (PHASE 5) */}
          {activeTab === 'focusConfig' && <AdminFocusConfigView />}

          {/* TAB: AI EVALUATOR MONITORING (PHASE 6) */}
          {activeTab === 'evaluatorMonitor' && <AdminEvaluatorMonitoringView />}

          {/* TAB: ANNOUNCEMENTS & NOTIFICATIONS */}
          {activeTab === 'notifications' && <AdminNotificationsView />}

          {/* TAB: ADMIN STAFF & RBAC */}
          {activeTab === 'staff' && <AdminStaffRolesView />}

          {/* TAB: EVALUATORS */}
          {activeTab === 'evaluators' && (
            <div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 16,
                }}
              >
                <div>
                  <h3
                    style={{
                      fontSize: 18,
                      fontWeight: 700,
                      margin: 0,
                      color: 'var(--text-primary, #0f172a)',
                    }}
                  >
                    Evaluator Staff Management
                  </h3>
                  <p
                    style={{
                      color: 'var(--text-secondary, #64748b)',
                      fontSize: 13,
                      margin: '4px 0 0',
                    }}
                  >
                    Invite evaluation panel members and review active evaluator accounts.
                  </p>
                </div>
                <Button onClick={() => setShowCreateEvalModal(true)} variant="primary" size="sm">
                  <Plus size={14} style={{ marginRight: 6 }} />
                  Invite Evaluator
                </Button>
              </div>

              <Surface style={{ padding: 0, overflow: 'hidden' }}>
                <table
                  style={{
                    width: '100%',
                    borderCollapse: 'collapse',
                    textAlign: 'left',
                    fontSize: 13,
                  }}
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
                      <th style={{ padding: '12px 16px' }}>Evaluator Name</th>
                      <th style={{ padding: '12px 16px' }}>Email</th>
                      <th style={{ padding: '12px 16px' }}>Role</th>
                      <th style={{ padding: '12px 16px' }}>Status</th>
                      <th style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {evaluators.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          style={{
                            padding: 30,
                            textAlign: 'center',
                            color: 'var(--text-secondary, #64748b)',
                          }}
                        >
                          No evaluators registered yet.
                        </td>
                      </tr>
                    ) : (
                      evaluators.map((ev) => (
                        <tr
                          key={ev.id || ev._id}
                          style={{ borderBottom: '1px solid var(--border-color, #e2e8f0)' }}
                        >
                          <td style={{ padding: '12px 16px', fontWeight: 600 }}>{ev.name}</td>
                          <td
                            style={{
                              padding: '12px 16px',
                              color: 'var(--text-secondary, #64748b)',
                            }}
                          >
                            {ev.email}
                          </td>
                          <td style={{ padding: '12px 16px' }}>
                            <Badge variant="primary">{ev.role}</Badge>
                          </td>
                          <td style={{ padding: '12px 16px' }}>
                            <Badge variant={ev.isActive ? 'success' : 'coral'}>
                              {ev.isActive ? 'Active' : 'Disabled'}
                            </Badge>
                          </td>
                          <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                            <Button
                              onClick={() => handleToggleEvaluatorStatus(ev)}
                              variant={ev.isActive ? 'danger' : 'secondary'}
                              size="sm"
                            >
                              {ev.isActive ? 'Deactivate' : 'Activate'}
                            </Button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </Surface>
            </div>
          )}

          {/* TAB: TASKS CATALOGUE */}
          {activeTab === 'tasks' && (
            <div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 16,
                }}
              >
                <div>
                  <h3
                    style={{
                      fontSize: 18,
                      fontWeight: 700,
                      margin: 0,
                      color: 'var(--text-primary, #0f172a)',
                    }}
                  >
                    Task Catalogue Management
                  </h3>
                  <p
                    style={{
                      color: 'var(--text-secondary, #64748b)',
                      fontSize: 13,
                      margin: '4px 0 0',
                    }}
                  >
                    Configure challenges and criteria across Prompt Engineering and AI tasks.
                  </p>
                </div>
                <Button onClick={openCreateTaskModal} variant="primary" size="sm">
                  <Plus size={14} style={{ marginRight: 6 }} />
                  Create Task
                </Button>
              </div>

              <Surface style={{ padding: 0, overflow: 'hidden' }}>
                <table
                  style={{
                    width: '100%',
                    borderCollapse: 'collapse',
                    textAlign: 'left',
                    fontSize: 13,
                  }}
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
                      <th style={{ padding: '12px 16px' }}>Task ID</th>
                      <th style={{ padding: '12px 16px' }}>Title</th>
                      <th style={{ padding: '12px 16px' }}>Category</th>
                      <th style={{ padding: '12px 16px' }}>Level</th>
                      <th style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tasks.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          style={{
                            padding: 30,
                            textAlign: 'center',
                            color: 'var(--text-secondary, #64748b)',
                          }}
                        >
                          No tasks configured in catalogue.
                        </td>
                      </tr>
                    ) : (
                      tasks.map((task) => (
                        <tr
                          key={task.id || task.taskId}
                          style={{ borderBottom: '1px solid var(--border-color, #e2e8f0)' }}
                        >
                          <td
                            style={{
                              padding: '12px 16px',
                              fontWeight: 600,
                              color: 'var(--aiims-purple, #6366f1)',
                            }}
                          >
                            {task.taskId}
                          </td>
                          <td style={{ padding: '12px 16px', fontWeight: 600 }}>{task.title}</td>
                          <td style={{ padding: '12px 16px' }}>{task.category}</td>
                          <td style={{ padding: '12px 16px' }}>Level {task.level}</td>
                          <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                              <Button
                                onClick={() => openEditTaskModal(task)}
                                variant="secondary"
                                size="sm"
                              >
                                <Edit2 size={13} style={{ marginRight: 4 }} /> Edit
                              </Button>
                              <Button
                                onClick={() => handleDeleteTask(task.taskId)}
                                variant="danger"
                                size="sm"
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
              </Surface>
            </div>
          )}

          {/* TAB: AUDIT LOGS */}
          {activeTab === 'audit' && (
            <div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 12,
                  marginBottom: 16,
                }}
              >
                <div>
                  <h3
                    style={{
                      fontSize: 18,
                      fontWeight: 700,
                      margin: 0,
                      color: 'var(--text-primary, #0f172a)',
                    }}
                  >
                    System Audit & Security Logs
                  </h3>
                  <p
                    style={{
                      color: 'var(--text-secondary, #64748b)',
                      fontSize: 13,
                      margin: '4px 0 0',
                    }}
                  >
                    Immutable historical records of administrative actions, user management, and
                    security events.
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <Button onClick={fetchData} variant="secondary" size="sm">
                    <RefreshCw
                      size={13}
                      className={loading ? 'animate-spin' : ''}
                      style={{ marginRight: 4 }}
                    />
                    Refresh
                  </Button>
                  <input
                    type="text"
                    placeholder="Search logs by actor, action..."
                    value={auditSearchQuery}
                    onChange={(e) => setAuditSearchQuery(e.target.value)}
                    style={{
                      padding: '7px 12px',
                      borderRadius: 6,
                      border: '1px solid var(--border-color, #e2e8f0)',
                      fontSize: 13,
                    }}
                  />
                  <select
                    value={auditFilterAction}
                    onChange={(e) => setAuditFilterAction(e.target.value)}
                    style={{
                      padding: '7px 12px',
                      borderRadius: 6,
                      border: '1px solid var(--border-color, #e2e8f0)',
                      fontSize: 13,
                    }}
                  >
                    <option value="ALL">All Actions</option>
                    <option value="QUESTION_CREATED">Question Created</option>
                    <option value="QUESTION_UPDATED">Question Updated</option>
                    <option value="QUESTION_PUBLISHED">Question Published</option>
                    <option value="QUESTION_ARCHIVED">Question Inactivated</option>
                    <option value="QUESTION_REASSIGNED">Question Reassigned</option>
                    <option value="CREDIT_REWARD_APPROVED">Credit Reward Approved (+15 AC)</option>
                    <option value="STAFF_SESSION_REVOKED">Staff Session Revoked</option>
                    <option value="STAFF_CREATED">Staff Invited</option>
                    <option value="STAFF_ROLE_UPDATED">Staff Role Updated</option>
                    <option value="INFERRED_TOOL_APPROVED">Inferred Tool Approved</option>
                    <option value="INFERRED_TOOL_REJECTED">Inferred Tool Dismissed</option>
                    <option value="FOCUS_TIMER_UPDATED">Focus Timers Configured</option>
                    <option value="LEARNER_ACTIVATED">Learner Activated</option>
                    <option value="LEARNER_DEACTIVATED">Learner Deactivated</option>
                    <option value="ADMIN_CREDIT_ADJUSTMENT">Credit Adjustment</option>
                    <option value="ADMIN_TOOL_CREATED">Tool Created</option>
                    <option value="ADMIN_TOOL_UPDATED">Tool Updated</option>
                    <option value="ADMIN_BROADCAST_NOTIFICATION">Notification Broadcast</option>
                    <option value="DEVICE_RESET">Device Reset</option>
                  </select>
                </div>
              </div>

              <Surface style={{ padding: 0, overflow: 'hidden' }}>
                <table
                  style={{
                    width: '100%',
                    borderCollapse: 'collapse',
                    textAlign: 'left',
                    fontSize: 13,
                  }}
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
                      <th style={{ padding: '12px 16px' }}>Timestamp</th>
                      <th style={{ padding: '12px 16px' }}>Actor</th>
                      <th style={{ padding: '12px 16px' }}>Action</th>
                      <th style={{ padding: '12px 16px' }}>Target</th>
                      <th style={{ padding: '12px 16px' }}>Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAuditLogs.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          style={{
                            padding: 30,
                            textAlign: 'center',
                            color: 'var(--text-secondary, #64748b)',
                          }}
                        >
                          No audit logs match your search.
                        </td>
                      </tr>
                    ) : (
                      filteredAuditLogs.map((log) => (
                        <tr
                          key={log.id}
                          style={{ borderBottom: '1px solid var(--border-color, #e2e8f0)' }}
                        >
                          <td
                            style={{
                              padding: '12px 16px',
                              fontSize: 12,
                              color: 'var(--text-secondary, #64748b)',
                            }}
                          >
                            {new Date(log.time).toLocaleString()}
                          </td>
                          <td style={{ padding: '12px 16px' }}>
                            <div style={{ fontWeight: 600 }}>{log.actorName || log.actor}</div>
                            <div style={{ fontSize: 11, color: 'var(--text-secondary, #64748b)' }}>
                              {log.actorRole}
                            </div>
                          </td>
                          <td style={{ padding: '12px 16px' }}>
                            <Badge variant="primary">{log.action}</Badge>
                          </td>
                          <td
                            style={{
                              padding: '12px 16px',
                              color: 'var(--text-secondary, #64748b)',
                            }}
                          >
                            {log.target || '—'}
                          </td>
                          <td
                            style={{
                              padding: '12px 16px',
                              fontSize: 12,
                              maxWidth: 300,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {log.details ? JSON.stringify(log.details) : '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </Surface>
            </div>
          )}

          {/* Fallback Legacy Tab: Reports */}
          {activeTab === 'reports' && (
            <AdminOverviewDashboardView onNavigateTab={(tab) => setActiveTab(tab as AdminTab)} />
          )}
        </main>
      </div>

      {/* Task Create / Edit Modal */}
      {showTaskModal && (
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
          <Surface style={{ width: '100%', maxWidth: 500, borderRadius: 12, padding: 24 }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 18,
              }}
            >
              <h3 style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>
                {editingTaskId ? 'Edit Task' : 'Create New Task'}
              </h3>
              <button
                onClick={() => setShowTaskModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            <form
              onSubmit={handleSaveTask}
              style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
            >
              {!editingTaskId && (
                <div>
                  <label
                    style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                  >
                    Task ID *
                  </label>
                  <input
                    type="text"
                    required
                    value={taskFormId}
                    onChange={(e) => setTaskFormId(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 12px',
                      borderRadius: 6,
                      border: '1px solid var(--border-color, #e2e8f0)',
                      fontSize: 13,
                    }}
                  />
                </div>
              )}

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                  Task Title *
                </label>
                <input
                  type="text"
                  required
                  value={taskFormTitle}
                  onChange={(e) => setTaskFormTitle(e.target.value)}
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
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                  Category
                </label>
                <input
                  type="text"
                  value={taskFormCategory}
                  onChange={(e) => setTaskFormCategory(e.target.value)}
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
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                  Difficulty Level
                </label>
                <select
                  value={taskFormLevel}
                  onChange={(e) => setTaskFormLevel(Number(e.target.value))}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: 6,
                    border: '1px solid var(--border-color, #e2e8f0)',
                    fontSize: 13,
                  }}
                >
                  <option value={1}>Level 1 (Beginner)</option>
                  <option value={2}>Level 2 (Intermediate)</option>
                  <option value={3}>Level 3 (Advanced)</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                  Description *
                </label>
                <textarea
                  required
                  rows={3}
                  value={taskFormDesc}
                  onChange={(e) => setTaskFormDesc(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: 6,
                    border: '1px solid var(--border-color, #e2e8f0)',
                    fontSize: 13,
                  }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 12 }}>
                <Button
                  onClick={() => setShowTaskModal(false)}
                  type="button"
                  variant="secondary"
                  size="sm"
                >
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm">
                  {editingTaskId ? 'Save Changes' : 'Create Task'}
                </Button>
              </div>
            </form>
          </Surface>
        </div>
      )}

      {/* Evaluator Invite Modal */}
      {showCreateEvalModal && (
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
          <Surface style={{ width: '100%', maxWidth: 460, borderRadius: 12, padding: 24 }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 18,
              }}
            >
              <h3 style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>Invite New Evaluator</h3>
              <button
                onClick={() => setShowCreateEvalModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            {createdInviteInfo ? (
              <div
                style={{
                  padding: 16,
                  background: '#ecfdf5',
                  borderRadius: 8,
                  border: '1px solid #d1fae5',
                  color: '#065f46',
                }}
              >
                <div
                  style={{
                    fontWeight: 700,
                    marginBottom: 8,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <CheckCircle2 size={18} /> Evaluator Invited
                </div>
                <p style={{ fontSize: 13, margin: '0 0 10px' }}>Temporary Password:</p>
                <div
                  style={{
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
                  {createdInviteInfo.temporaryPassword}
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
                  <Button
                    onClick={() => {
                      setShowCreateEvalModal(false);
                      setCreatedInviteInfo(null);
                    }}
                    variant="primary"
                    size="sm"
                  >
                    Done
                  </Button>
                </div>
              </div>
            ) : (
              <form
                onSubmit={handleCreateEvaluator}
                style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
              >
                <div>
                  <label
                    style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                  >
                    Evaluator Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={evalName}
                    onChange={(e) => setEvalName(e.target.value)}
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
                    Evaluator Email *
                  </label>
                  <input
                    type="email"
                    required
                    value={evalEmail}
                    onChange={(e) => setEvalEmail(e.target.value)}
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
                    Temporary Password (Optional)
                  </label>
                  <input
                    type="password"
                    value={evalTempPassword}
                    onChange={(e) => setEvalTempPassword(e.target.value)}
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
                    onClick={() => setShowCreateEvalModal(false)}
                    type="button"
                    variant="secondary"
                    size="sm"
                  >
                    Cancel
                  </Button>
                  <Button type="submit" variant="primary" size="sm">
                    Send Invitation
                  </Button>
                </div>
              </form>
            )}
          </Surface>
        </div>
      )}
    </div>
  );
};
