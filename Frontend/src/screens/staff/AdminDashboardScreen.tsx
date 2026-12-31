import React, { useState, useEffect, useRef } from 'react';
import {
  Users,
  CheckCircle2,
  AlertCircle,
  Plus,
  RefreshCw,
  BookOpen,
  BarChart3,
  Trash2,
  Edit2,
  FileText,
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
  ChevronRight,
  Mail,
  LogOut,
  Settings,
  Archive,
  Download,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { EvaluatorItem, TaskItem, AuditLogItem } from '../../types';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { AdminSubmissionsReviewView } from './AdminSubmissionsReviewView';
import { AdminOverviewDashboardView } from './AdminOverviewDashboardView';
import { AdminLearnersView } from './AdminLearnersView';
import { AdminToolsManagementView } from './AdminToolsManagementView';
import { AdminNotificationsView } from './AdminNotificationsView';
import { AdminStaffRolesView } from './AdminStaffRolesView';
import { AdminQuestionBankView } from './AdminQuestionBankView';
import { AdminAssignmentsView } from './AdminAssignmentsView';
import { AdminClarityCoursesView } from './AdminClarityCoursesView';
import { AdminFocusSetsView } from './AdminFocusSetsView';
import { AdminRecycleBinView } from './AdminRecycleBinView';
import { StaffTwoStepNotice } from '../../components/staff/StaffTwoStepSetup';
import { useTheme } from '../../context/ThemeContext';
import { useCreditPrices } from '../../hooks/useCreditPrices';
import { useLearner } from '../../context/LearnerContext';
import { useAdminRoute, type AdminTab } from '../../utils/adminRoutes';
import { formatPageTitle } from '../../utils/pageTitle';
import { ModalOverlay } from '../../components/common/ModalOverlay';
import { formatDateTime } from '../../utils/formatDate';

const MOBILE_QUERY = '(max-width: 767px)';
const STAFF_NAME_MAX_LENGTH = 100;

const isMobileViewport = (): boolean =>
  typeof window.matchMedia === 'function' && window.matchMedia(MOBILE_QUERY).matches;

interface FormError {
  message: string;
  field?: string;
}

const formErrorStyle: React.CSSProperties = {
  padding: '10px 12px',
  borderRadius: 8,
  background: 'var(--aiims-card-rose-bg, #fee2e2)',
  border: '1px solid var(--aiims-card-rose-border, #fecaca)',
  color: 'var(--aiims-card-rose-text, #991b1b)',
  fontSize: 13,
};

export const AdminDashboardScreen: React.FC = () => {
  const { tab: activeTab, subTab, navigate } = useAdminRoute();
  const creditPrices = useCreditPrices();
  const [submissionFilterStatus, setSubmissionFilterStatus] = useState<string>('all');
  const [loading, setLoading] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(() => !isMobileViewport());

  const { theme, toggleTheme, isDarkMode } = useTheme();
  const { state, logout } = useLearner();
  const currentUser = state?.profile;

  const assignmentSubTab = activeTab === 'assignments' ? subTab : 'assignments';
  const settingsSubTab = activeTab === 'settings' ? subTab : 'general';
  const setAssignmentSubTab = (next: string) => navigate('assignments', next);
  const setSettingsSubTab = (next: string) => navigate('settings', next);

  const goToSection = (tab: AdminTab) => {
    navigate(tab);
    if (isMobileViewport()) setSidebarOpen(false);
  };

  // The sidebar is a drawer on phones: start closed there and open on wider screens
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(MOBILE_QUERY);
    const handleChange = () => setSidebarOpen(!query.matches);
    query.addEventListener?.('change', handleChange);
    return () => query.removeEventListener?.('change', handleChange);
  }, []);

  useEffect(() => {
    const closeDrawer = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isMobileViewport()) setSidebarOpen(false);
    };
    window.addEventListener('keydown', closeDrawer);
    return () => window.removeEventListener('keydown', closeDrawer);
  }, []);

  // Platform Settings State
  const [discoveryStatus, setDiscoveryStatus] = useState<Record<string, any> | null>(null);
  const [exclusionConfig, setExclusionConfig] = useState<Record<string, any> | null>(null);
  const [settingsLoading, setSettingsLoading] = useState(false);

  // Evaluators Data
  const [evaluators, setEvaluators] = useState<EvaluatorItem[]>([]);
  const [showCreateEvalModal, setShowCreateEvalModal] = useState(false);
  const [evalName, setEvalName] = useState('');
  const [evalEmail, setEvalEmail] = useState('');
  const [evalFormError, setEvalFormError] = useState<FormError | null>(null);
  const [invitingEvaluator, setInvitingEvaluator] = useState(false);
  const [resendingEvalId, setResendingEvalId] = useState<string | null>(null);
  const [deleteEvaluatorTarget, setDeleteEvaluatorTarget] = useState<EvaluatorItem | null>(null);
  const [createdInviteInfo, setCreatedInviteInfo] = useState<{
    evaluatorId?: string;
    evaluatorEmail?: string;
    emailSent?: boolean;
    emailError?: string;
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
  const [taskFormError, setTaskFormError] = useState<FormError | null>(null);
  const [savingTask, setSavingTask] = useState(false);
  // Blocks a second submit fired before React has re-rendered the disabled button
  const submitLockRef = useRef(false);

  // 4. Audit Logs Data
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [auditFilterAction, setAuditFilterAction] = useState('ALL');
  const [auditSearchQuery, setAuditSearchQuery] = useState('');

  // Fetch data depending on active tab
  const fetchData = async () => {
    setLoading(true);
    setErrorBanner(null);
    try {
      if (activeTab === 'evaluators') {
        const res = await apiClient.getEvaluators();
        if (res && res.success && Array.isArray(res.evaluators)) {
          setEvaluators(res.evaluators);
        }
      } else if (
        activeTab === 'tasks' ||
        (activeTab === 'assignments' && assignmentSubTab === 'tasks')
      ) {
        const res = await apiClient.getAdminTasks();
        if (res && res.success && Array.isArray(res.tasks)) {
          setTasks(res.tasks);
        }
      } else if (
        activeTab === 'audit' ||
        (activeTab === 'settings' && settingsSubTab === 'audit')
      ) {
        const res = await apiClient.getAdminAuditLogs({ limit: 100 });
        if (res && res.success && Array.isArray(res.auditLogs)) {
          setAuditLogs(res.auditLogs);
        }
      } else if (activeTab === 'settings' && settingsSubTab === 'general') {
        setSettingsLoading(true);
        try {
          const [discRes, exRes] = await Promise.all([
            apiClient.adminGetToolsDiscoveryStatus(),
            apiClient.getAdminExclusionConfig(),
          ]);
          if (discRes?.success) setDiscoveryStatus(discRes);
          if (exRes?.success && exRes.config) setExclusionConfig(exRes.config);
        } finally {
          setSettingsLoading(false);
        }
      }
    } catch (err: any) {
      setErrorBanner(err.message || 'Failed to fetch admin data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setSuccessBanner(null);
    fetchData();
  }, [activeTab, assignmentSubTab, settingsSubTab]);

  // Evaluator Actions
  const handleCreateEvaluator = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current) return;
    if (!evalName.trim() || !evalEmail.trim()) {
      setEvalFormError({
        message: 'Name and email are required.',
        field: evalName.trim() ? 'email' : 'name',
      });
      return;
    }

    submitLockRef.current = true;
    setInvitingEvaluator(true);
    setEvalFormError(null);
    try {
      const res = await apiClient.createEvaluator({
        name: evalName.trim(),
        email: evalEmail.trim(),
      });

      if (res && res.success) {
        setCreatedInviteInfo({
          evaluatorId: res.evaluator?.id,
          evaluatorEmail: res.evaluator?.email || evalEmail.trim(),
          emailSent: Boolean(res.emailSent),
          emailError: res.emailError,
        });
        if (res.emailSent) {
          setSuccessBanner(res.message || `Evaluator ${res.evaluator?.name} invited via email.`);
        }
        setEvalName('');
        setEvalEmail('');
        const updated = await apiClient.getEvaluators();
        if (updated?.evaluators) setEvaluators(updated.evaluators);
      } else {
        const message = res?.error || 'Failed to create evaluator.';
        setEvalFormError({
          message,
          field: res?.field || (/email/i.test(message) ? 'email' : undefined),
        });
      }
    } catch (err: any) {
      setEvalFormError({ message: err.message || 'Failed to create evaluator.' });
    } finally {
      submitLockRef.current = false;
      setInvitingEvaluator(false);
    }
  };

  const handleResendEvaluatorInvite = async (evalId: string, emailAddress: string) => {
    setResendingEvalId(evalId);
    setErrorBanner(null);
    setSuccessBanner(null);
    try {
      const res = await apiClient.resendEvaluatorInvite(evalId);
      if (res && res.success && res.emailSent) {
        setSuccessBanner(res.message || `Activation email re-sent to ${emailAddress}.`);
        if (createdInviteInfo?.evaluatorId === evalId) {
          setCreatedInviteInfo({
            ...createdInviteInfo,
            emailSent: true,
            emailError: undefined,
          });
        }
      } else {
        const errMsg = res?.emailError || res?.error || 'SMTP delivery failed.';
        setErrorBanner(
          errMsg.toLowerCase().includes('smtp')
            ? `Refreshed 48h invite token for ${emailAddress}, but email delivery requires configuring SMTP_HOST, SMTP_USER, and SMTP_PASS on the server.`
            : `Failed to deliver activation email to ${emailAddress}: ${errMsg}`
        );
        if (createdInviteInfo?.evaluatorId === evalId) {
          setCreatedInviteInfo({
            ...createdInviteInfo,
            emailSent: false,
            emailError: errMsg,
          });
        }
      }
    } catch (err: any) {
      setErrorBanner(err?.message || 'Failed to resend activation email.');
    } finally {
      setResendingEvalId(null);
    }
  };

  const handleConfirmDeleteEvaluator = async () => {
    if (!deleteEvaluatorTarget) return;
    const evalId = String(deleteEvaluatorTarget.id || deleteEvaluatorTarget._id || '');
    if (!evalId) return;
    try {
      const res = await apiClient.adminDeleteUser(evalId);
      if (res && res.success) {
        setSuccessBanner(res.message || `Evaluator ${deleteEvaluatorTarget.name} removed.`);
        setDeleteEvaluatorTarget(null);
        const updated = await apiClient.getEvaluators();
        if (updated?.evaluators) setEvaluators(updated.evaluators);
      } else {
        setErrorBanner(res?.error || 'Failed to deactivate evaluator.');
      }
    } catch (err: any) {
      setErrorBanner(err?.message || 'Failed to delete evaluator.');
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

  const openInviteModal = () => {
    setEvalFormError(null);
    setCreatedInviteInfo(null);
    setShowCreateEvalModal(true);
  };

  const closeInviteModal = () => {
    setShowCreateEvalModal(false);
    setCreatedInviteInfo(null);
  };

  // Task Actions
  const openCreateTaskModal = () => {
    setTaskFormError(null);
    setEditingTaskId(null);
    setTaskFormId(`task-${Date.now().toString().slice(-4)}`);
    setTaskFormTitle('');
    setTaskFormDesc('');
    setTaskFormCategory('Prompt Engineering');
    setTaskFormLevel(1);
    setShowTaskModal(true);
  };

  const openEditTaskModal = (task: TaskItem) => {
    setTaskFormError(null);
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
    if (submitLockRef.current) return;
    if (!taskFormTitle.trim() || !taskFormDesc.trim()) {
      setTaskFormError({
        message: 'Title and description are required.',
        field: taskFormTitle.trim() ? 'description' : 'title',
      });
      return;
    }

    submitLockRef.current = true;
    setSavingTask(true);
    setTaskFormError(null);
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
          setTaskFormError({ message: res?.error || 'Failed to update task.' });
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
          const message = res?.error || 'Failed to create task.';
          setTaskFormError({ message, field: /\bid\b/i.test(message) ? 'id' : undefined });
        }
      }
    } catch (err: any) {
      setTaskFormError({ message: err.message || 'Failed to save task.' });
    } finally {
      submitLockRef.current = false;
      setSavingTask(false);
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    if (!window.confirm(`Move task "${taskId}" to the Permanent Recycle Bin?`)) return;
    try {
      const res = await apiClient.deleteAdminTask(taskId);
      if (res && res.success) {
        setSuccessBanner('Task moved to Permanent Recycle Bin.');
        setTasks((prev) =>
          prev.filter((t) => t.taskId !== taskId && t.id !== taskId && t._id !== taskId)
        );
      } else {
        setErrorBanner(res?.error || 'Failed to move task to Recycle Bin.');
      }
    } catch (err: any) {
      setErrorBanner(err.message || 'Failed to move task to Recycle Bin.');
    }
  };

  // Filtered Audit Logs
  const filteredAuditLogs = auditLogs.filter((log) => {
    if (auditFilterAction !== 'ALL' && log.action !== auditFilterAction) {
      return false;
    }
    if (auditSearchQuery.trim()) {
      const q = auditSearchQuery.toLowerCase();
      const matchActor = `${log.actorName || ''} ${log.actorEmail || ''} ${log.actor}`
        .toLowerCase()
        .includes(q);
      const matchAction = (log.action || '').toLowerCase().includes(q);
      const matchTarget = `${log.target || ''} ${log.targetLabel || ''}`.toLowerCase().includes(q);
      return matchActor || matchAction || matchTarget;
    }
    return true;
  });

  // Navigation Items Definition (Super Admin 9-Section Governance Console)
  const navSections = [
    {
      title: 'Platform Overview',
      items: [{ id: 'overview', label: 'Platform Overview', icon: BarChart3 }],
    },
    {
      title: 'User & Access Management',
      items: [
        { id: 'learners', label: 'Students Management', icon: Users },
        { id: 'evaluators', label: 'Evaluators Management', icon: UserCheck },
      ],
    },
    {
      title: 'Curriculum & Monitoring',
      items: [
        { id: 'clarityCourses', label: 'Clarity Courses', icon: BookOpen },
        { id: 'focusSets', label: 'Focus Practice Sets', icon: CheckCircle2 },
        { id: 'assignments', label: 'Assignments Management', icon: Layers },
        { id: 'submissions', label: 'Submissions Monitoring', icon: FileText },
        { id: 'tools', label: 'AI Tools Management', icon: Wrench },
      ],
    },
    {
      title: 'Governance & Configuration',
      items: [
        { id: 'recycleBin', label: 'Recycle Bin', icon: Archive },
        { id: 'notifications', label: 'Notifications', icon: Megaphone },
        { id: 'settings', label: 'Platform Settings', icon: Settings },
      ],
    },
  ];

  const handleAdminLogout = async () => {
    await logout();
    window.location.href = '/staff/login';
  };

  const tabTitles: Record<AdminTab, string> = {
    overview: 'Platform Overview',
    learners: 'Students Management',
    evaluators: 'Evaluators Management',
    clarityCourses: 'Clarity Course Management',
    focusSets: 'Focus Practice Sets Management',
    assignments: 'Assignments Management',
    questionBank: 'Question Bank',
    tasks: 'Task Catalogue',
    submissions: 'Submissions Monitoring',
    tools: 'AI Tools Management',
    recycleBin: 'Permanent Recycle Bin',
    notifications: 'Notifications',
    settings: 'Platform Settings',
    staff: 'Roles & Access',
    audit: 'System Audit Logs',
  };
  const sectionTitle = tabTitles[activeTab];

  useEffect(() => {
    document.title = formatPageTitle(`${sectionTitle} · Admin Console`);
  }, [sectionTitle]);

  return (
    <div
      className="aiims-admin-console"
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
        id="admin-sidebar"
        aria-label="Admin navigation"
        className={`aiims-admin-sidebar${sidebarOpen ? ' is-open' : ''}`}
        style={{
          width: sidebarOpen ? 260 : 72,
          flexShrink: 0,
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
            aria-expanded={sidebarOpen}
            aria-controls="admin-sidebar"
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
                      onClick={() => goToSection(item.id as AdminTab)}
                      aria-label={item.label}
                      aria-current={isActive ? 'page' : undefined}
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

        {/* Sidebar Footer — account and Sign Out */}
        <div
          style={{
            padding: '14px',
            borderTop: '1px solid var(--border-color, #e2e8f0)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          {sidebarOpen ? (
            <>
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
                    flexShrink: 0,
                  }}
                >
                  {currentUser?.name ? currentUser.name.charAt(0).toUpperCase() : 'A'}
                </div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div
                    style={{
                      fontSize: 13,
                      fontWeight: 700,
                      color: 'var(--text-primary, #0f172a)',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {currentUser?.name || 'Super Administrator'}
                  </div>
                  <div
                    style={{
                      fontSize: 11,
                      color: 'var(--text-secondary, #64748b)',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {currentUser?.email || 'Super Admin'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleAdminLogout}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  width: '100%',
                  padding: '8px 12px',
                  borderRadius: 8,
                  border: '1px solid var(--border-color, #e2e8f0)',
                  background: 'rgba(239, 68, 68, 0.06)',
                  color: 'var(--aiims-token-coral-accent, #dc2626)',
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <LogOut size={14} />
                Sign Out
              </button>
            </>
          ) : (
            <button
              aria-label="Sign Out"
              type="button"
              onClick={handleAdminLogout}
              title="Logout"
              style={{
                width: 36,
                height: 36,
                borderRadius: 8,
                border: '1px solid var(--border-color, #e2e8f0)',
                background: 'rgba(239, 68, 68, 0.06)',
                color: 'var(--aiims-token-coral-accent, #dc2626)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                margin: '0 auto',
              }}
            >
              <LogOut size={16} />
            </button>
          )}
        </div>
      </aside>
      <button
        type="button"
        className="aiims-admin-sidebar-backdrop"
        aria-label="Close navigation menu"
        onClick={() => setSidebarOpen(false)}
      />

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
        {/* Top Admin Header */}
        <header
          style={{
            height: 64,
            backgroundColor: 'var(--surface-primary, #ffffff)',
            borderBottom: '1px solid var(--border-color, #e2e8f0)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: '0 clamp(12px, 3vw, 24px)',
            position: 'sticky',
            top: 0,
            zIndex: 30,
          }}
        >
          {/* Left Title / Breadcrumbs */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            {!sidebarOpen && (
              <button
                aria-label="Open navigation menu"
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
                minWidth: 0,
              }}
            >
              <span className="aiims-staff-header-extra" style={{ whiteSpace: 'nowrap' }}>
                AIIMS Super Admin
              </span>
              <ChevronRight
                size={14}
                className="aiims-staff-header-extra"
                style={{ flexShrink: 0 }}
                aria-hidden="true"
              />
              <span
                style={{
                  fontWeight: 700,
                  color: 'var(--text-primary, #0f172a)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {sectionTitle}
              </span>
            </div>
          </div>

          {/* Right Header Actions */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexShrink: 0 }}>
            <span className="aiims-staff-header-extra">
              <Badge variant="primary">Super Admin (admin)</Badge>
            </span>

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
            <button
              type="button"
              onClick={handleAdminLogout}
              aria-label="Sign Out"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                minHeight: 36,
                fontSize: 13,
                fontWeight: 700,
                color: 'var(--aiims-token-coral-accent, #dc2626)',
                border: '1px solid rgba(239, 68, 68, 0.25)',
                padding: '7px 12px',
                borderRadius: 8,
                background: 'rgba(239, 68, 68, 0.06)',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              <LogOut size={14} />
              <span className="aiims-admin-wide-only">Sign Out</span>
            </button>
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
              margin: '16px 24px 0',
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

        {/* Tab Content Views */}
        <main style={{ flex: 1, padding: 'clamp(12px, 3vw, 24px)' }}>
          <StaffTwoStepNotice />

          {/* TAB: DASHBOARD OVERVIEW */}
          {activeTab === 'overview' && (
            <AdminOverviewDashboardView
              onNavigateTab={(tab, filter) => {
                if (tab === 'submissions') {
                  setSubmissionFilterStatus(filter?.submissionStatus || 'all');
                }
                navigate(tab as AdminTab);
              }}
            />
          )}

          {/* TAB: USERS (STUDENTS) */}
          {activeTab === 'learners' && <AdminLearnersView />}

          {/* TAB: PROMPT SUBMISSIONS (READ-ONLY MONITORING) */}
          {activeTab === 'submissions' && (
            <AdminSubmissionsReviewView initialStatusFilter={submissionFilterStatus} />
          )}

          {/* TAB: AI TOOLS CATALOG */}
          {activeTab === 'tools' && <AdminToolsManagementView />}

          {/* TAB: CLARITY COURSE MANAGEMENT */}
          {activeTab === 'clarityCourses' && <AdminClarityCoursesView />}

          {/* TAB: FOCUS PRACTICE SETS MANAGEMENT */}
          {activeTab === 'focusSets' && <AdminFocusSetsView />}

          {/* TAB: PERMANENT RECYCLE BIN */}
          {activeTab === 'recycleBin' && <AdminRecycleBinView />}

          {/* TAB: QUESTION BANK */}
          {activeTab === 'questionBank' && <AdminQuestionBankView />}

          {/* TAB: ASSIGNMENTS MANAGEMENT (Assignments + Question Bank + Task Catalogue) */}
          {activeTab === 'assignments' && (
            <div>
              <div
                style={{
                  display: 'flex',
                  gap: 8,
                  marginBottom: 18,
                  borderBottom: '1px solid var(--border-color, #e2e8f0)',
                  paddingBottom: 12,
                  flexWrap: 'wrap',
                }}
              >
                <Button
                  size="sm"
                  variant={assignmentSubTab === 'assignments' ? 'primary' : 'secondary'}
                  onClick={() => setAssignmentSubTab('assignments')}
                >
                  Student Assignments
                </Button>
                <Button
                  size="sm"
                  variant={assignmentSubTab === 'questionBank' ? 'primary' : 'secondary'}
                  onClick={() => setAssignmentSubTab('questionBank')}
                >
                  Question Bank
                </Button>
                <Button
                  size="sm"
                  variant={assignmentSubTab === 'tasks' ? 'primary' : 'secondary'}
                  onClick={() => setAssignmentSubTab('tasks')}
                >
                  Task Catalogue
                </Button>
              </div>
              {assignmentSubTab === 'assignments' && <AdminAssignmentsView />}
              {assignmentSubTab === 'questionBank' && <AdminQuestionBankView />}
              {assignmentSubTab === 'tasks' && (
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
                      <h3 style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>
                        Task Catalogue Management
                      </h3>
                      <p
                        style={{
                          color: 'var(--text-secondary, #64748b)',
                          fontSize: 13,
                          margin: '4px 0 0',
                        }}
                      >
                        Configure prompt tasks available across Clarity and Focus modules.
                      </p>
                    </div>
                    <Button onClick={openCreateTaskModal} variant="primary" size="sm">
                      <Plus size={14} style={{ marginRight: 6 }} />
                      Create Task
                    </Button>
                  </div>
                  <Surface style={{ padding: 0, overflowX: 'auto' }}>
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
                              <td style={{ padding: '12px 16px', fontWeight: 600 }}>
                                {task.title}
                              </td>
                              <td style={{ padding: '12px 16px' }}>{task.category}</td>
                              <td style={{ padding: '12px 16px' }}>Level {task.level}</td>
                              <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                                <div
                                  style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}
                                >
                                  <Button
                                    onClick={() => openEditTaskModal(task)}
                                    variant="secondary"
                                    size="sm"
                                  >
                                    <Edit2 size={13} style={{ marginRight: 4 }} /> Edit
                                  </Button>
                                  <Button
                                    aria-label="Delete"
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
            </div>
          )}

          {/* TAB: ANNOUNCEMENTS & NOTIFICATIONS */}
          {activeTab === 'notifications' && <AdminNotificationsView />}

          {/* TAB: PLATFORM SETTINGS (Governance, Policies, Staff Roles & Audit Logs) */}
          {activeTab === 'settings' && (
            <div>
              <div
                style={{
                  display: 'flex',
                  gap: 8,
                  marginBottom: 18,
                  borderBottom: '1px solid var(--border-color, #e2e8f0)',
                  paddingBottom: 12,
                  flexWrap: 'wrap',
                }}
              >
                <Button
                  size="sm"
                  variant={settingsSubTab === 'general' ? 'primary' : 'secondary'}
                  onClick={() => setSettingsSubTab('general')}
                >
                  Platform Policies &amp; Security
                </Button>
                <Button
                  size="sm"
                  variant={settingsSubTab === 'staff' ? 'primary' : 'secondary'}
                  onClick={() => setSettingsSubTab('staff')}
                >
                  Roles &amp; Staff Access
                </Button>
                <Button
                  size="sm"
                  variant={settingsSubTab === 'audit' ? 'primary' : 'secondary'}
                  onClick={() => setSettingsSubTab('audit')}
                >
                  System Audit Logs
                </Button>
              </div>

              {settingsSubTab === 'general' && (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
                    gap: 16,
                  }}
                >
                  <Surface style={{ padding: 20 }}>
                    <h3 style={{ fontSize: 16, fontWeight: 700, margin: '0 0 8px' }}>
                      Role Architecture &amp; Security
                    </h3>
                    <p
                      style={{
                        fontSize: 13,
                        color: 'var(--text-secondary, #64748b)',
                        margin: '0 0 14px',
                      }}
                    >
                      Platform enforces 3 canonical backend-verified roles with isolated portals and
                      server-side RBAC.
                    </p>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
                      <div>
                        <strong>
                          Super Admin (<code>admin</code>):
                        </strong>{' '}
                        Platform management console (<code>/staff/admin</code>), read-only
                        submission monitoring.
                      </div>
                      <div>
                        <strong>
                          Evaluator (<code>evaluator</code>):
                        </strong>{' '}
                        Review queue, student directory, prompt execution, rubric scoring (
                        <code>/staff/queue</code>).
                      </div>
                      <div>
                        <strong>
                          Student (<code>learner</code>):
                        </strong>{' '}
                        Learning journey, baseline assessment, Clarity/Focus, wallet &amp; results (
                        <code>/home</code>).
                      </div>
                    </div>
                  </Surface>

                  <Surface style={{ padding: 20 }}>
                    <h3 style={{ fontSize: 16, fontWeight: 700, margin: '0 0 8px' }}>
                      Active Credit Rules (Server Enforced)
                    </h3>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
                      <div>
                        Baseline Completed Attempt Deduction: <strong>-100 AC (once)</strong>
                      </div>
                      <div>
                        First Clarity / Focus Question per Level: <strong>Free (0 AC)</strong>
                      </div>
                      <div>
                        Subsequent Clarity / Focus Questions:{' '}
                        <strong>
                          {creditPrices
                            ? `-${creditPrices.clarity} AC / -${creditPrices.focus} AC each`
                            : 'Loading...'}
                        </strong>
                      </div>
                      <div>
                        High Score Reward (&gt;95/100): <strong>+10 AC (once)</strong>
                      </div>
                    </div>
                  </Surface>

                  <Surface style={{ padding: 20 }}>
                    <h3 style={{ fontSize: 16, fontWeight: 700, margin: '0 0 8px' }}>
                      AI Integrations &amp; Question Protection
                    </h3>
                    {settingsLoading && !discoveryStatus && !exclusionConfig ? (
                      <p style={{ fontSize: 13, color: 'var(--text-secondary, #64748b)' }}>
                        Loading settings...
                      </p>
                    ) : (
                      <div
                        style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}
                      >
                        <div>
                          Configured AI Providers Active:{' '}
                          <strong>
                            {discoveryStatus?.configuredProvidersCount ??
                              discoveryStatus?.status?.configuredProviders ??
                              'Server Protected'}
                          </strong>
                        </div>
                        <div>
                          Exclusion Window Days:{' '}
                          <strong>{exclusionConfig?.exclusionDays ?? 90} days</strong>
                        </div>
                        <div>
                          Environment Credentials &amp; Keys:{' '}
                          <strong>Protected server-side (never exposed)</strong>
                        </div>
                        <div style={{ marginTop: 6 }}>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={async () => {
                              await fetchData();
                              setSuccessBanner('Platform settings refreshed.');
                            }}
                          >
                            <RefreshCw size={13} style={{ marginRight: 6 }} />
                            Refresh Platform Settings
                          </Button>
                        </div>
                      </div>
                    )}
                  </Surface>
                </div>
              )}

              {settingsSubTab === 'staff' && <AdminStaffRolesView />}

              {settingsSubTab === 'audit' && (
                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: 12,
                      flexWrap: 'wrap',
                      gap: 10,
                    }}
                  >
                    <h3 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>
                      Recent Security &amp; Audit Events
                    </h3>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <input
                        aria-label="Search logs..."
                        type="text"
                        placeholder="Search logs..."
                        value={auditSearchQuery}
                        onChange={(e) => setAuditSearchQuery(e.target.value)}
                        style={{
                          padding: '6px 10px',
                          borderRadius: 6,
                          border: '1px solid var(--border-color, #e2e8f0)',
                          fontSize: 13,
                        }}
                      />
                      <Button size="sm" variant="secondary" onClick={fetchData}>
                        <RefreshCw size={13} style={{ marginRight: 4 }} /> Refresh
                      </Button>
                    </div>
                  </div>
                  <Surface style={{ padding: 0, overflowX: 'auto' }}>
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
                          <th style={{ padding: '10px 14px' }}>Time</th>
                          <th style={{ padding: '10px 14px' }}>Actor</th>
                          <th style={{ padding: '10px 14px' }}>Action</th>
                          <th style={{ padding: '10px 14px' }}>Target</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredAuditLogs.length === 0 ? (
                          <tr>
                            <td
                              colSpan={4}
                              style={{
                                padding: 24,
                                textAlign: 'center',
                                color: 'var(--text-secondary, #64748b)',
                              }}
                            >
                              No audit logs match your filter.
                            </td>
                          </tr>
                        ) : (
                          filteredAuditLogs.slice(0, 50).map((log) => (
                            <tr
                              key={log.id}
                              style={{ borderBottom: '1px solid var(--border-color, #e2e8f0)' }}
                            >
                              <td
                                style={{
                                  padding: '10px 14px',
                                  fontSize: 12,
                                  color: 'var(--text-secondary, #64748b)',
                                }}
                              >
                                {formatDateTime(log.time)}
                              </td>
                              <td style={{ padding: '10px 14px', fontWeight: 600 }}>
                                {log.actorName || log.actor}
                                {log.actorEmail && (
                                  <div
                                    style={{
                                      fontSize: 11,
                                      fontWeight: 400,
                                      color: 'var(--text-secondary, #64748b)',
                                    }}
                                  >
                                    {log.actorEmail}
                                  </div>
                                )}
                              </td>
                              <td style={{ padding: '10px 14px' }}>
                                <Badge variant="primary">{log.action}</Badge>
                              </td>
                              <td
                                style={{
                                  padding: '10px 14px',
                                  color: 'var(--text-secondary, #64748b)',
                                  overflowWrap: 'anywhere',
                                }}
                                title={log.target || undefined}
                              >
                                {log.targetLabel || log.target || '—'}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </Surface>
                </div>
              )}
            </div>
          )}

          {/* TAB: ROLES & ACCESS (RBAC) */}
          {activeTab === 'staff' && <AdminStaffRolesView />}

          {/* TAB: EVALUATORS */}
          {activeTab === 'evaluators' && (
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
                    Evaluators
                  </h3>
                  <p
                    style={{
                      color: 'var(--text-secondary, #64748b)',
                      fontSize: 13,
                      margin: '4px 0 0',
                    }}
                  >
                    Invite evaluators via secure activation email and manage existing evaluator
                    accounts.
                  </p>
                </div>
                <Button onClick={openInviteModal} variant="primary" size="sm">
                  <Plus size={14} style={{ marginRight: 6 }} />
                  Invite Evaluator
                </Button>
              </div>

              <Surface style={{ padding: 0, overflowX: 'auto' }}>
                {/* Phones get one card per evaluator instead of desktop columns (BUG-026) */}
                <table
                  className="aiims-card-table"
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
                          <td
                            title={ev.name}
                            style={{
                              padding: '12px 16px',
                              fontWeight: 600,
                              maxWidth: 260,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {ev.name}
                          </td>
                          <td
                            style={{
                              padding: '12px 16px',
                              color: 'var(--text-secondary, #64748b)',
                              overflowWrap: 'anywhere',
                            }}
                          >
                            {ev.email}
                          </td>
                          <td style={{ padding: '12px 16px' }}>
                            <Badge variant="primary">Evaluator</Badge>
                          </td>
                          <td style={{ padding: '12px 16px' }}>
                            <Badge
                              variant={
                                !ev.isActive
                                  ? 'coral'
                                  : ev.mustChangePassword
                                    ? 'warning'
                                    : 'success'
                              }
                            >
                              {!ev.isActive
                                ? 'Disabled'
                                : ev.mustChangePassword
                                  ? 'Pending Activation'
                                  : 'Active'}
                            </Badge>
                          </td>
                          <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                              {ev.isActive && ev.mustChangePassword && (
                                <Button
                                  onClick={() =>
                                    handleResendEvaluatorInvite(String(ev.id || ev._id), ev.email)
                                  }
                                  variant="secondary"
                                  size="sm"
                                  disabled={resendingEvalId === String(ev.id || ev._id)}
                                  title="Resend Activation Email"
                                >
                                  <Mail size={13} style={{ marginRight: 4 }} />
                                  {resendingEvalId === String(ev.id || ev._id)
                                    ? 'Sending...'
                                    : 'Resend Invite'}
                                </Button>
                              )}
                              <Button
                                onClick={() => handleToggleEvaluatorStatus(ev)}
                                variant="secondary"
                                size="sm"
                              >
                                {ev.isActive ? 'Deactivate' : 'Activate'}
                              </Button>
                              <Button
                                aria-label="Delete / Deactivate Evaluator"
                                onClick={() => setDeleteEvaluatorTarget(ev)}
                                variant="danger"
                                size="sm"
                                title="Delete / Deactivate Evaluator"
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

              <Surface style={{ padding: 0, overflowX: 'auto' }}>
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
                                aria-label="Delete"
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
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <Button
                    onClick={() => {
                      const csvRows = [
                        ['Time', 'Actor', 'Role', 'Action', 'Target', 'Details'].join(','),
                        ...filteredAuditLogs.map((l) =>
                          [
                            new Date(l.time).toISOString(),
                            `"${String(l.actorName || l.actor).replace(/"/g, '""')}"`,
                            `"${String(l.actorRole || '').replace(/"/g, '""')}"`,
                            `"${String(l.action || '').replace(/"/g, '""')}"`,
                            `"${String(l.target || '').replace(/"/g, '""')}"`,
                            `"${JSON.stringify(l.details || {}).replace(/"/g, '""')}"`,
                          ].join(',')
                        ),
                      ];
                      const blob = new Blob([csvRows.join('\n')], {
                        type: 'text/csv;charset=utf-8;',
                      });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `aiims-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
                      a.click();
                      URL.revokeObjectURL(url);
                      setSuccessBanner('Exported filtered audit logs to CSV.');
                    }}
                    variant="secondary"
                    size="sm"
                  >
                    <Download size={13} style={{ marginRight: 4 }} />
                    Export CSV
                  </Button>
                  <Button onClick={fetchData} variant="secondary" size="sm">
                    <RefreshCw
                      size={13}
                      className={loading ? 'animate-spin' : ''}
                      style={{ marginRight: 4 }}
                    />
                    Refresh
                  </Button>
                  <input
                    aria-label="Search audit logs"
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
                    aria-label="Filter by action"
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
                    <option value="CLARITY_STREAM_CREATED">Clarity Stream Created</option>
                    <option value="CLARITY_STREAM_UPDATED">Clarity Stream Updated</option>
                    <option value="CLARITY_STREAM_PUBLISHED">Clarity Stream Published</option>
                    <option value="CLARITY_STREAM_UNPUBLISHED">Clarity Stream Unpublished</option>
                    <option value="CLARITY_MATERIAL_CREATED">Clarity Material Added</option>
                    <option value="CLARITY_COURSE_TOOL_LINKED">Clarity AI Tool Linked</option>
                    <option value="ITEM_MOVED_TO_RECYCLE_BIN">Moved to Recycle Bin</option>
                    <option value="RECYCLE_BIN_RESTORED">Restored from Recycle Bin</option>
                    <option value="QUESTION_CREATED">Question Created</option>
                    <option value="QUESTION_UPDATED">Question Updated</option>
                    <option value="QUESTION_PUBLISHED">Question Published</option>
                    <option value="QUESTION_ARCHIVED">Question Inactivated</option>
                    <option value="QUESTION_REASSIGNED">Question Reassigned</option>
                    <option value="CREDIT_REWARD_APPROVED">Credit Reward Approved (+10 AC)</option>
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

              <Surface style={{ padding: 0, overflowX: 'auto' }}>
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
                            {formatDateTime(log.time)}
                          </td>
                          <td style={{ padding: '12px 16px' }}>
                            <div style={{ fontWeight: 600 }}>{log.actorName || log.actor}</div>
                            <div style={{ fontSize: 11, color: 'var(--text-secondary, #64748b)' }}>
                              {[log.actorEmail, log.actorRole].filter(Boolean).join(' · ')}
                            </div>
                          </td>
                          <td style={{ padding: '12px 16px' }}>
                            <Badge variant="primary">{log.action}</Badge>
                          </td>
                          <td
                            style={{
                              padding: '12px 16px',
                              color: 'var(--text-secondary, #64748b)',
                              overflowWrap: 'anywhere',
                            }}
                            title={log.target || undefined}
                          >
                            {log.targetLabel || log.target || '—'}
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
        </main>
      </div>

      {/* Task Create / Edit Modal */}
      {showTaskModal && (
        <ModalOverlay
          onClose={() => setShowTaskModal(false)}
          busy={savingTask}
          label={editingTaskId ? 'Edit Task' : 'Create New Task'}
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
                aria-label="Close"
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
              {taskFormError && (
                <div role="alert" style={formErrorStyle}>
                  {taskFormError.message}
                </div>
              )}
              {!editingTaskId && (
                <div>
                  <label
                    htmlFor="admin-dashboard-screen-field-1"
                    style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                  >
                    Task ID *
                  </label>
                  <input
                    id="admin-dashboard-screen-field-1"
                    type="text"
                    required
                    value={taskFormId}
                    aria-invalid={taskFormError?.field === 'id' || undefined}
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
                <label
                  htmlFor="admin-dashboard-screen-field-2"
                  style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                >
                  Task Title *
                </label>
                <input
                  id="admin-dashboard-screen-field-2"
                  type="text"
                  required
                  value={taskFormTitle}
                  aria-invalid={taskFormError?.field === 'title' || undefined}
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
                <label
                  htmlFor="admin-dashboard-screen-field-3"
                  style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                >
                  Category
                </label>
                <input
                  id="admin-dashboard-screen-field-3"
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
                <label
                  htmlFor="admin-dashboard-screen-field-4"
                  style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                >
                  Difficulty Level
                </label>
                <select
                  id="admin-dashboard-screen-field-4"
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
                <label
                  htmlFor="admin-dashboard-screen-field-5"
                  style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                >
                  Description *
                </label>
                <textarea
                  id="admin-dashboard-screen-field-5"
                  required
                  rows={3}
                  value={taskFormDesc}
                  aria-invalid={taskFormError?.field === 'description' || undefined}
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
                <Button type="submit" variant="primary" size="sm" disabled={savingTask}>
                  {savingTask ? 'Saving...' : editingTaskId ? 'Save Changes' : 'Create Task'}
                </Button>
              </div>
            </form>
          </Surface>
        </ModalOverlay>
      )}

      {/* Evaluator Invite Modal */}
      {showCreateEvalModal && (
        <ModalOverlay
          onClose={closeInviteModal}
          busy={invitingEvaluator}
          label="Invite New Evaluator"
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
                aria-label="Close"
                type="button"
                onClick={closeInviteModal}
                disabled={invitingEvaluator}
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

            {createdInviteInfo ? (
              <div
                style={{
                  padding: 16,
                  background: createdInviteInfo.emailSent
                    ? 'var(--aiims-card-mint-bg, #ecfdf5)'
                    : 'var(--aiims-card-rose-bg, #fef2f2)',
                  borderRadius: 8,
                  border: createdInviteInfo.emailSent
                    ? '1px solid #d1fae5'
                    : '1px solid var(--aiims-card-rose-border, #fecaca)',
                  color: createdInviteInfo.emailSent
                    ? 'var(--aiims-card-mint-text, #065f46)'
                    : 'var(--aiims-card-rose-text, #991b1b)',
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
                  {createdInviteInfo.emailSent ? (
                    <>
                      <CheckCircle2 size={18} /> Evaluator Account Created &amp; Invited
                    </>
                  ) : (
                    <>
                      <AlertCircle size={18} /> Evaluator Created — Email Delivery Failed
                    </>
                  )}
                </div>
                <p style={{ fontSize: 13, margin: '0 0 10px' }}>
                  {createdInviteInfo.emailSent
                    ? `Activation email delivered to ${createdInviteInfo.evaluatorEmail} so the evaluator can set their password securely.`
                    : `Activation email could not be sent to ${createdInviteInfo.evaluatorEmail}: ${createdInviteInfo.emailError?.replace(/\.+$/, '') || 'SMTP service is not configured'}. Once SMTP is configured, use Resend Activation Email.`}
                </p>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
                  {!createdInviteInfo.emailSent && createdInviteInfo.evaluatorId && (
                    <Button
                      onClick={() =>
                        handleResendEvaluatorInvite(
                          createdInviteInfo.evaluatorId!,
                          createdInviteInfo.evaluatorEmail || ''
                        )
                      }
                      disabled={resendingEvalId === createdInviteInfo.evaluatorId}
                      variant="secondary"
                      size="sm"
                    >
                      <Mail size={13} style={{ marginRight: 5 }} />
                      {resendingEvalId === createdInviteInfo.evaluatorId
                        ? 'Sending...'
                        : 'Resend Activation Email'}
                    </Button>
                  )}
                  <Button onClick={closeInviteModal} variant="primary" size="sm">
                    Done
                  </Button>
                </div>
              </div>
            ) : (
              <form
                onSubmit={handleCreateEvaluator}
                style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
              >
                {evalFormError && (
                  <div id="admin-invite-error" role="alert" style={formErrorStyle}>
                    {evalFormError.message}
                  </div>
                )}
                <div>
                  <label
                    htmlFor="admin-dashboard-screen-field-6"
                    style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                  >
                    Evaluator Name *
                  </label>
                  <input
                    id="admin-dashboard-screen-field-6"
                    type="text"
                    required
                    maxLength={STAFF_NAME_MAX_LENGTH}
                    value={evalName}
                    aria-invalid={evalFormError?.field === 'name' || undefined}
                    aria-describedby={evalFormError ? 'admin-invite-error' : undefined}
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
                    htmlFor="admin-dashboard-screen-field-7"
                    style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                  >
                    Evaluator Email *
                  </label>
                  <input
                    id="admin-dashboard-screen-field-7"
                    type="email"
                    required
                    value={evalEmail}
                    aria-invalid={evalFormError?.field === 'email' || undefined}
                    aria-describedby={evalFormError ? 'admin-invite-error' : undefined}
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

                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: 8,
                    background: 'rgba(99, 102, 241, 0.06)',
                    fontSize: 12,
                    color: 'var(--text-secondary, #475569)',
                  }}
                >
                  A secure activation link will be sent via email so the evaluator sets their own
                  password. Admins never view or store evaluator passwords.
                </div>

                <div
                  style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 12 }}
                >
                  <Button
                    onClick={closeInviteModal}
                    disabled={invitingEvaluator}
                    type="button"
                    variant="secondary"
                    size="sm"
                  >
                    Cancel
                  </Button>
                  <Button type="submit" variant="primary" size="sm" disabled={invitingEvaluator}>
                    {invitingEvaluator ? 'Sending...' : 'Send Invitation'}
                  </Button>
                </div>
              </form>
            )}
          </Surface>
        </ModalOverlay>
      )}

      {/* Delete Evaluator Confirmation Modal */}
      {deleteEvaluatorTarget && (
        <ModalOverlay
          onClose={() => setDeleteEvaluatorTarget(null)}
          label="Confirm Evaluator Removal"
        >
          <Surface style={{ width: '100%', maxWidth: 420, borderRadius: 12, padding: 24 }}>
            <h3 style={{ fontSize: 18, fontWeight: 700, margin: '0 0 8px' }}>
              Confirm Evaluator Removal
            </h3>
            <p style={{ fontSize: 13, color: 'var(--text-secondary, #64748b)', marginBottom: 18 }}>
              Are you sure you want to deactivate evaluator{' '}
              <strong>{deleteEvaluatorTarget.name}</strong> ({deleteEvaluatorTarget.email}) and
              revoke all active sessions? Existing evaluations and scores remain preserved.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <Button onClick={() => setDeleteEvaluatorTarget(null)} variant="secondary" size="sm">
                Cancel
              </Button>
              <Button onClick={handleConfirmDeleteEvaluator} variant="danger" size="sm">
                Confirm Remove
              </Button>
            </div>
          </Surface>
        </ModalOverlay>
      )}
    </div>
  );
};
