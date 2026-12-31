import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Target,
  Plus,
  RefreshCw,
  Eye,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Globe,
  Lock,
  X,
  Search,
  Database,
  Layers,
  Upload,
  ArrowUp,
  ArrowDown,
  Edit3,
  Link2,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import {
  FocusAdminDashboardResponse,
  FocusAdminQuestionBankItem,
  FocusChallengeTier,
} from '../../types';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { AdminFocusQuestionEditor } from './AdminFocusQuestionEditor';
import { AdminFocusBulkImportView } from './AdminFocusBulkImportView';
import { ModalOverlay } from '../../components/common/ModalOverlay';
import { useAdminRoute } from '../../utils/adminRoutes';

interface AdminFocusSetRow {
  id: string;
  slug: string;
  setNumber: number;
  difficulty: FocusChallengeTier;
  category?: string;
  title: string;
  description: string;
  durationSeconds: number;
  passingScore: number;
  isPublished: boolean;
  questions: Array<{
    id: string;
    questionId?: string | null;
    questionType: 'PROMPT' | 'MCQ';
    title: string;
    promptText: string;
    instructions: string;
    options?: Array<{ id: string; label: string }>;
    correctOptionId?: string | null;
    explanation?: string;
    sortOrder: number;
    question?: {
      questionId: string;
      status: string;
      topic: string;
      level: string;
    } | null;
  }>;
  _count?: { attempts: number };
}

type AdminCmsTab = 'dashboard' | 'sets' | 'editor' | 'import';

const QUESTIONS_PER_SET = 10;

export const AdminFocusSetsView: React.FC = () => {
  const { subTab, navigate } = useAdminRoute();
  const cmsTab = (subTab || 'dashboard') as AdminCmsTab;
  const setCmsTab = useCallback((tab: AdminCmsTab) => navigate('focusSets', tab), [navigate]);
  const [dashboard, setDashboard] = useState<FocusAdminDashboardResponse | null>(null);
  const [sets, setSets] = useState<AdminFocusSetRow[]>([]);
  const [selectedSetId, setSelectedSetId] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [previewSet, setPreviewSet] = useState<AdminFocusSetRow | null>(null);

  // Dashboard Question Bank Filters & Server Pagination
  const [searchInput, setSearchInput] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [filterDifficulty, setFilterDifficulty] = useState('ALL');
  const [filterDomain, setFilterDomain] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [page, setPage] = useState(1);

  // Set Create / Edit Form & Set Filter
  const [setEditorDifficultyFilter, setSetEditorDifficultyFilter] = useState<
    'ALL' | FocusChallengeTier
  >('ALL');
  const [editingSetId, setEditingSetId] = useState<string | null>(null);
  const [setDifficulty, setSetDifficulty] = useState<FocusChallengeTier>('Easy');
  const [setCategory, setSetCategory] = useState('Prompt Engineering');
  const [setNumber, setSetNumber] = useState(3);
  const [setTitle, setSetTitle] = useState('');
  const [setDesc, setSetDesc] = useState('');
  const [setDurationMin, setSetDurationMin] = useState(10);

  // Question Creation / Edit state
  const [editingQuestion, setEditingQuestion] = useState<FocusAdminQuestionBankItem | null>(null);

  // Bank picker inside Set Editor
  const [bankPickerQuestions, setBankPickerQuestions] = useState<FocusAdminQuestionBankItem[]>([]);
  const [selectedAttachIds, setSelectedAttachIds] = useState<string[]>([]);
  const [pickerInput, setPickerInput] = useState('');
  const [pickerSearch, setPickerSearch] = useState('');
  const alertsRef = useRef<HTMLDivElement>(null);
  const loadSeqRef = useRef(0);

  const loadAll = useCallback(async () => {
    const reqSeq = ++loadSeqRef.current;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [dashRes, setsRes, bankPickerRes] = await Promise.all([
        apiClient.adminGetFocusDashboard({
          page,
          limit: 8,
          search: searchTerm,
          difficulty: filterDifficulty,
          domain: filterDomain,
          status: filterStatus,
        }),
        apiClient.adminListFocusSets(),
        apiClient.adminGetFocusDashboard({
          page: 1,
          limit: 50,
          status: 'APPROVED',
          search: pickerSearch,
        }),
      ]);

      if (reqSeq !== loadSeqRef.current) return;

      if (dashRes?.success) {
        const rawStats = (dashRes.stats ?? {}) as Partial<FocusAdminDashboardResponse['stats']>;
        const rawQuestions = (dashRes.questions ?? {}) as Partial<
          FocusAdminDashboardResponse['questions']
        >;
        setDashboard({
          ...dashRes,
          stats: {
            totalFocusQuestions: rawStats.totalFocusQuestions ?? 0,
            approvedQuestions: rawStats.approvedQuestions ?? 0,
            draftQuestions: rawStats.draftQuestions ?? 0,
            rejectedQuestions: rawStats.rejectedQuestions ?? 0,
            easyQuestions: rawStats.easyQuestions ?? 0,
            mediumQuestions: rawStats.mediumQuestions ?? 0,
            hardQuestions: rawStats.hardQuestions ?? 0,
            totalSets: rawStats.totalSets ?? 0,
            publishedSets: rawStats.publishedSets ?? 0,
            draftSets: rawStats.draftSets ?? 0,
            assignedQuestionsCount: rawStats.assignedQuestionsCount ?? 0,
            unassignedQuestionsCount: rawStats.unassignedQuestionsCount ?? 0,
            activeMappedSlots: rawStats.activeMappedSlots ?? 0,
          },
          distribution: Array.isArray(dashRes.distribution) ? dashRes.distribution : [],
          questions: {
            items: Array.isArray(rawQuestions.items) ? rawQuestions.items : [],
            total: rawQuestions.total ?? 0,
            page: rawQuestions.page ?? 1,
            limit: rawQuestions.limit ?? 8,
            totalPages: rawQuestions.totalPages ?? 1,
          },
        });
      } else if (dashRes?.error) {
        setErrorMsg(dashRes.error);
      }

      if (setsRes?.success && Array.isArray(setsRes.sets)) {
        setSets(setsRes.sets);
        setSelectedSetId((current) => current || setsRes.sets[0]?.id || '');
      }

      if (bankPickerRes?.success && Array.isArray(bankPickerRes.questions?.items)) {
        setBankPickerQuestions(bankPickerRes.questions.items);
      }
    } catch (err: unknown) {
      if (reqSeq !== loadSeqRef.current) return;
      setErrorMsg(err instanceof Error ? err.message : 'Network error loading Focus CMS.');
    } finally {
      if (reqSeq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [page, searchTerm, filterDifficulty, filterDomain, filterStatus, pickerSearch]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Search the picker once typing pauses rather than on every key press
  useEffect(() => {
    const timer = window.setTimeout(() => setPickerSearch(pickerInput.trim()), 350);
    return () => window.clearTimeout(timer);
  }, [pickerInput]);

  // Status messages belong to the tab they were raised on
  useEffect(() => {
    setErrorMsg(null);
    setSuccessMsg(null);
  }, [cmsTab]);

  useEffect(() => {
    if (successMsg || errorMsg) {
      alertsRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [successMsg, errorMsg]);

  const selectedSet = sets.find((s) => s.id === selectedSetId) || sets[0] || null;
  const availableDomains = dashboard?.domains || [
    'Prompt Engineering',
    'Evaluation & Auditing',
    'Agentic Systems',
  ];

  const handleSaveSet = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const editingSet = editingSetId ? sets.find((s) => s.id === editingSetId) : null;
      const res = await apiClient.adminUpsertFocusSet({
        ...(editingSetId ? { id: editingSetId } : {}),
        setNumber: Number(setNumber) || 1,
        difficulty: setDifficulty,
        category: setCategory.trim() || 'General Practice',
        title: setTitle.trim(),
        description: setDesc.trim(),
        durationSeconds: Math.max(60, (Number(setDurationMin) || 10) * 60),
        ...(editingSet ? { isPublished: editingSet.isPublished } : { isPublished: false }),
      });
      if (res?.success) {
        setSuccessMsg(
          editingSetId
            ? `Updated Focus set "${res.set.title}".`
            : `Created Draft Focus set "${res.set.title}".`
        );
        setEditingSetId(null);
        setSetTitle('');
        setSetDesc('');
        setSelectedSetId(res.set.id);
        await loadAll();
      } else {
        setErrorMsg(res?.error || 'Failed to save Focus set.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save Focus set.');
    }
  };

  const startEditSet = (row: AdminFocusSetRow) => {
    setEditingSetId(row.id);
    setSetDifficulty(row.difficulty);
    setSetCategory(row.category || 'Prompt Engineering');
    setSetNumber(row.setNumber);
    setSetTitle(row.title);
    setSetDesc(row.description || '');
    setSetDurationMin(Math.max(1, Math.round(row.durationSeconds / 60)));
    setCmsTab('sets');
  };

  const handleTogglePublish = async (row: AdminFocusSetRow) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiClient.adminToggleFocusSetPublish(row.id, !row.isPublished);
      if (res?.success) {
        setSuccessMsg(
          `${row.title} is now ${!row.isPublished ? 'Published' : 'Unpublished (Draft)'}.`
        );
        await loadAll();
      } else {
        setErrorMsg(res?.error || 'Failed to update publish status.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update publish status.');
    }
  };

  const handleDeleteFocusSet = async (setRow: AdminFocusSetRow) => {
    if (
      !window.confirm(
        `Move Focus set "${setRow.title}" (${setRow.difficulty} #${setRow.setNumber}) to the Permanent Recycle Bin?`
      )
    ) {
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiClient.adminDeleteFocusSet(setRow.id);
      if (res?.success) {
        setSuccessMsg(
          `Focus set "${setRow.title}" moved to Permanent Recycle Bin (historical student attempts preserved).`
        );
        if (editingSetId === setRow.id) {
          setEditingSetId(null);
          setSetTitle('');
          setSetDesc('');
        }
        await loadAll();
      } else {
        setErrorMsg(res?.error || 'Failed to move Focus set to Recycle Bin.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to move Focus set to Recycle Bin.');
    }
  };

  const handleDeleteBankQuestion = async (q: FocusAdminQuestionBankItem) => {
    if (!window.confirm(`Move question "${q.title}" to the Permanent Recycle Bin?`)) {
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiClient.adminDeleteQuestionBankItem(q.questionId);
      if (res?.success) {
        setSuccessMsg(`Focus question "${q.title}" moved to Permanent Recycle Bin.`);
        await loadAll();
      } else {
        setErrorMsg(res?.error || 'Failed to move question to Recycle Bin.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to move question to Recycle Bin.');
    }
  };

  const handleOpenPreview = async (setId: string) => {
    setErrorMsg(null);
    try {
      const res = await apiClient.adminPreviewFocusSet(setId);
      if (res?.success && res.set) {
        setPreviewSet(res.set);
      } else {
        setErrorMsg(res?.error || 'Failed to preview set.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to preview set.');
    }
  };

  const handleAttachSelectedQuestions = async (questionIdsToAttach: string[]) => {
    if (!selectedSet || questionIdsToAttach.length === 0) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiClient.adminAttachQuestionsToSet(selectedSet.id, questionIdsToAttach);
      if (res?.success) {
        setSuccessMsg(`Attached ${res.attachedCount} question(s) to "${selectedSet.title}".`);
        setSelectedAttachIds([]);
        await loadAll();
      } else {
        setErrorMsg(res?.error || 'Failed to attach questions to set.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to attach questions.');
    }
  };

  const handleMoveQuestion = async (index: number, direction: -1 | 1) => {
    if (!selectedSet) return;
    const list = [...selectedSet.questions];
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    const [moved] = list.splice(index, 1);
    list.splice(targetIdx, 0, moved);
    setErrorMsg(null);
    try {
      const res = await apiClient.adminReorderFocusSet(
        selectedSet.id,
        list.map((q) => q.id)
      );
      if (res?.success) {
        setSuccessMsg('Updated question order inside set.');
        await loadAll();
      } else {
        setErrorMsg(res?.error || 'Failed to reorder questions.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Reorder request failed.');
    }
  };

  const handleRemoveFromSet = async (itemId: string, qTitle: string) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiClient.adminDeleteFocusSetQuestion(itemId);
      if (res?.success) {
        setSuccessMsg(
          `Removed "${qTitle}" from active set (historical learner attempts remain preserved).`
        );
        await loadAll();
      } else {
        setErrorMsg(res?.error || 'Failed to remove question.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to remove question.');
    }
  };

  const selectStyle: React.CSSProperties = {
    padding: '8px 10px',
    borderRadius: '8px',
    border: '1px solid var(--aiims-border-card, #cbd5e1)',
    backgroundColor: 'var(--aiims-bg-card, #ffffff)',
    color: 'var(--aiims-text-heading, #0f172a)',
    fontSize: '13px',
  };

  const setSelectOptions = sets.map((s) => ({
    id: s.id,
    title: s.title,
    difficulty: s.difficulty,
    setNumber: s.setNumber,
    isPublished: s.isPublished,
    questionCount: s.questions.length,
  }));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div>
          <h2
            style={{
              margin: 0,
              fontSize: '22px',
              fontWeight: 800,
              color: 'var(--aiims-text-heading, #0f172a)',
            }}
          >
            Focus Question Bank &amp; Sets CMS
          </h2>
          <p
            style={{
              margin: '4px 0 0',
              fontSize: '13px',
              color: 'var(--aiims-text-secondary, #64748b)',
            }}
          >
            Super Admin authoring console: manage unlimited Easy, Medium, and Hard question banks,
            craft &amp; validate questions, organize 10-question sets, and import PDF, Word,
            PowerPoint, CSV, or JSON files.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <Button
            variant="primary"
            size="sm"
            icon={<Plus size={14} />}
            onClick={() => {
              setEditingQuestion(null);
              setCmsTab('editor');
            }}
          >
            New Question
          </Button>
          <Button variant="secondary" size="sm" onClick={loadAll} icon={<RefreshCw size={14} />}>
            {loading ? 'Refreshing...' : 'Refresh Stats'}
          </Button>
        </div>
      </div>

      {/* KPI Metrics Row: Dynamic PostgreSQL Question Bank & Question Sets Statistics */}
      {dashboard?.stats && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))',
            gap: '12px',
          }}
        >
          <Surface variant="bordered" radius="lg" padding="md">
            <div
              style={{
                fontSize: '11.5px',
                fontWeight: 700,
                color: 'var(--aiims-text-muted, #64748b)',
                textTransform: 'uppercase',
              }}
            >
              Question Bank Total
            </div>
            <div
              style={{
                fontSize: '26px',
                fontWeight: 900,
                color: 'var(--aiims-token-lavender-accent, #7c3aed)',
                marginTop: '4px',
              }}
            >
              {dashboard.stats.totalFocusQuestions}
            </div>
            <div
              style={{
                fontSize: '11.5px',
                color: 'var(--aiims-text-secondary, #64748b)',
                marginTop: '4px',
              }}
            >
              {dashboard.stats.approvedQuestions} Approved · {dashboard.stats.draftQuestions} Draft
            </div>
          </Surface>

          <Surface variant="bordered" radius="lg" padding="md">
            <div
              style={{
                fontSize: '11.5px',
                fontWeight: 700,
                color: 'var(--aiims-text-muted, #64748b)',
                textTransform: 'uppercase',
              }}
            >
              Bank By Difficulty
            </div>
            <div
              style={{
                fontSize: '17px',
                fontWeight: 900,
                color: 'var(--aiims-text-heading, #0f172a)',
                marginTop: '8px',
                lineHeight: 1.35,
              }}
            >
              <span style={{ color: 'var(--aiims-token-mint-accent, #059669)' }}>
                {dashboard.stats.easyQuestions}E
              </span>
              {' · '}
              <span style={{ color: 'var(--aiims-token-sunshine-accent, #d97706)' }}>
                {dashboard.stats.mediumQuestions}M
              </span>
              {' · '}
              <span style={{ color: 'var(--aiims-token-coral-accent, #dc2626)' }}>
                {dashboard.stats.hardQuestions}H
              </span>
            </div>
            <div
              style={{
                fontSize: '11.5px',
                color: 'var(--aiims-text-secondary, #64748b)',
                marginTop: '6px',
              }}
            >
              Easy · Medium · Hard (Unlimited)
            </div>
          </Surface>

          <Surface variant="bordered" radius="lg" padding="md">
            <div
              style={{
                fontSize: '11.5px',
                fontWeight: 700,
                color: 'var(--aiims-text-muted, #64748b)',
                textTransform: 'uppercase',
              }}
            >
              Question Sets
            </div>
            <div
              style={{
                fontSize: '26px',
                fontWeight: 900,
                color: 'var(--aiims-token-mint-accent, #059669)',
                marginTop: '4px',
              }}
            >
              {dashboard.stats.totalSets}
            </div>
            <div
              style={{
                fontSize: '11.5px',
                color: 'var(--aiims-text-secondary, #64748b)',
                marginTop: '4px',
              }}
            >
              {dashboard.stats.publishedSets} Published · {dashboard.stats.draftSets} Draft
            </div>
          </Surface>

          <Surface variant="bordered" radius="lg" padding="md">
            <div
              style={{
                fontSize: '11.5px',
                fontWeight: 700,
                color: 'var(--aiims-text-muted, #64748b)',
                textTransform: 'uppercase',
              }}
            >
              Assigned To Sets
            </div>
            <div
              style={{
                fontSize: '26px',
                fontWeight: 900,
                color: 'var(--aiims-token-sky-accent, #2563eb)',
                marginTop: '4px',
              }}
            >
              {dashboard.stats.assignedQuestionsCount}
            </div>
            <div
              style={{
                fontSize: '11.5px',
                color: 'var(--aiims-text-secondary, #64748b)',
                marginTop: '4px',
              }}
            >
              {dashboard.stats.activeMappedSlots} active set slots filled
            </div>
          </Surface>

          <Surface variant="bordered" radius="lg" padding="md">
            <div
              style={{
                fontSize: '11.5px',
                fontWeight: 700,
                color: 'var(--aiims-text-muted, #64748b)',
                textTransform: 'uppercase',
              }}
            >
              Unmapped / Unassigned
            </div>
            <div
              style={{
                fontSize: '26px',
                fontWeight: 900,
                color: 'var(--aiims-token-sunshine-accent, #d97706)',
                marginTop: '4px',
              }}
            >
              {dashboard.stats.unassignedQuestionsCount}
            </div>
            <div
              style={{
                fontSize: '11.5px',
                color: 'var(--aiims-text-secondary, #64748b)',
                marginTop: '4px',
              }}
            >
              Questions not yet assigned to sets
            </div>
          </Surface>
        </div>
      )}

      {/* Dynamic Easy / Medium / Hard Distribution Strip (No Fixed Caps) */}
      {Array.isArray(dashboard?.distribution) && dashboard.distribution.length > 0 && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
            gap: '12px',
          }}
        >
          {dashboard.distribution.map((dist) => {
            const approvedPct =
              dist.totalQuestions > 0
                ? Math.min(100, Math.round((dist.approvedQuestions / dist.totalQuestions) * 100))
                : 0;
            return (
              <Surface key={dist.difficulty} variant="bordered" radius="lg" padding="md">
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '6px 10px',
                    marginBottom: '8px',
                  }}
                >
                  <Badge
                    variant={
                      dist.difficulty === 'Hard'
                        ? 'coral'
                        : dist.difficulty === 'Medium'
                          ? 'warning'
                          : 'success'
                    }
                    size="sm"
                  >
                    {dist.difficulty.toUpperCase()} BANK
                  </Badge>
                  <span
                    style={{
                      fontSize: '12px',
                      fontWeight: 700,
                      color: 'var(--aiims-text-muted, #64748b)',
                    }}
                  >
                    {dist.publishedSets} Published · {dist.draftSets} Draft Sets
                  </span>
                </div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: '12.5px',
                    marginBottom: '6px',
                  }}
                >
                  <span>
                    Total Questions: <strong>{dist.totalQuestions}</strong>
                  </span>
                  <span>
                    Approved: <strong>{dist.approvedQuestions}</strong> ({approvedPct}%)
                  </span>
                </div>
                <div
                  style={{
                    height: '7px',
                    borderRadius: '9999px',
                    backgroundColor: 'var(--aiims-bg-card-subtle, #e2e8f0)',
                    overflow: 'hidden',
                    marginBottom: '6px',
                  }}
                >
                  <div
                    style={{
                      width: `${approvedPct}%`,
                      height: '100%',
                      backgroundColor:
                        dist.difficulty === 'Hard'
                          ? '#dc2626'
                          : dist.difficulty === 'Medium'
                            ? '#d97706'
                            : '#059669',
                    }}
                  />
                </div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: '11.5px',
                    color: 'var(--aiims-text-secondary, #64748b)',
                  }}
                >
                  <span>Draft Questions: {dist.draftQuestions}</span>
                  <span>Unmapped: {dist.unmappedQuestions}</span>
                </div>
              </Surface>
            );
          })}
        </div>
      )}

      {/* Alerts */}
      <div
        ref={alertsRef}
        style={{ display: errorMsg || successMsg ? 'grid' : 'none', gap: '10px' }}
      >
        {errorMsg && (
          <div
            style={{
              padding: '10px 14px',
              borderRadius: '8px',
              backgroundColor: 'var(--aiims-card-rose-bg, #fee2e2)',
              color: 'var(--aiims-card-rose-text, #991b1b)',
              fontSize: '13px',
              display: 'flex',
              gap: '8px',
              alignItems: 'center',
            }}
          >
            <AlertCircle size={15} /> {errorMsg}
          </div>
        )}
        {successMsg && (
          <div
            style={{
              padding: '10px 14px',
              borderRadius: '8px',
              backgroundColor: 'var(--aiims-card-mint-bg, #dcfce7)',
              color: 'var(--aiims-card-mint-text, #166534)',
              fontSize: '13px',
              display: 'flex',
              gap: '8px',
              alignItems: 'center',
            }}
          >
            <CheckCircle2 size={15} /> {successMsg}
          </div>
        )}
      </div>

      {/* Sub-Navigation Tabs */}
      <div
        style={{
          display: 'flex',
          gap: '8px',
          flexWrap: 'wrap',
          borderBottom: '1px solid var(--aiims-border-card, #e2e8f0)',
          paddingBottom: '10px',
        }}
      >
        <Button
          size="sm"
          variant={cmsTab === 'dashboard' ? 'primary' : 'outline'}
          icon={<Database size={14} />}
          onClick={() => setCmsTab('dashboard')}
        >
          Question Bank Dashboard
        </Button>
        <Button
          size="sm"
          variant={cmsTab === 'sets' ? 'primary' : 'outline'}
          icon={<Layers size={14} />}
          onClick={() => setCmsTab('sets')}
        >
          Question Set Editor ({sets.length})
        </Button>
        <Button
          size="sm"
          variant={cmsTab === 'editor' ? 'primary' : 'outline'}
          icon={<Edit3 size={14} />}
          onClick={() => setCmsTab('editor')}
        >
          {editingQuestion ? 'Edit Question' : 'Question Creation Editor'}
        </Button>
        <Button
          size="sm"
          variant={cmsTab === 'import' ? 'primary' : 'outline'}
          icon={<Upload size={14} />}
          onClick={() => setCmsTab('import')}
        >
          Bulk Import (Docs / CSV / JSON)
        </Button>
      </div>

      {/* TAB 1: QUESTION BANK DASHBOARD */}
      {cmsTab === 'dashboard' && dashboard?.questions && (
        <Surface variant="bordered" radius="lg" padding="lg">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '10px',
              marginBottom: '14px',
            }}
          >
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flex: '1 1 240px' }}>
                <input
                  aria-label="Search question title, description, or ID..."
                  placeholder="Search question title, description, or ID..."
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      setPage(1);
                      setSearchTerm(searchInput);
                    }
                  }}
                  style={{ ...selectStyle, flex: 1 }}
                />
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Search size={13} />}
                  onClick={() => {
                    setPage(1);
                    setSearchTerm(searchInput);
                  }}
                >
                  Search
                </Button>
              </div>
              <select
                aria-label="Filter by difficulty"
                value={filterDifficulty}
                onChange={(e) => {
                  setPage(1);
                  setFilterDifficulty(e.target.value);
                }}
                style={selectStyle}
              >
                <option value="ALL">All Difficulties</option>
                <option value="Easy">Easy</option>
                <option value="Medium">Medium</option>
                <option value="Hard">Hard</option>
              </select>
              <select
                aria-label="Filter by domain"
                value={filterDomain}
                onChange={(e) => {
                  setPage(1);
                  setFilterDomain(e.target.value);
                }}
                style={selectStyle}
              >
                <option value="ALL">All Domains</option>
                {availableDomains.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter by status"
                value={filterStatus}
                onChange={(e) => {
                  setPage(1);
                  setFilterStatus(e.target.value);
                }}
                style={selectStyle}
              >
                <option value="ALL">All Statuses</option>
                <option value="APPROVED">APPROVED</option>
                <option value="DRAFT">DRAFT</option>
                <option value="PENDING">PENDING</option>
                <option value="REJECTED">REJECTED</option>
              </select>
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
              <thead>
                <tr
                  style={{
                    borderBottom: '1px solid var(--aiims-border-card, #e2e8f0)',
                    textAlign: 'left',
                  }}
                >
                  <th style={{ padding: '9px' }}>Title / ID</th>
                  <th style={{ padding: '9px' }}>Difficulty</th>
                  <th style={{ padding: '9px' }}>Domain</th>
                  <th style={{ padding: '9px' }}>Type</th>
                  <th style={{ padding: '9px' }}>Status</th>
                  <th style={{ padding: '9px' }}>Mapped Sets</th>
                  <th style={{ padding: '9px' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {dashboard.questions.items.map((q) => (
                  <tr
                    key={q.id}
                    style={{ borderBottom: '1px solid var(--aiims-border-card, #e2e8f0)' }}
                  >
                    <td style={{ padding: '9px', maxWidth: '300px' }}>
                      <div style={{ fontWeight: 700, color: 'var(--aiims-text-heading, #0f172a)' }}>
                        {q.title}
                      </div>
                      <div
                        style={{ fontSize: '11.5px', color: 'var(--aiims-text-muted, #64748b)' }}
                      >
                        {q.questionId}
                      </div>
                    </td>
                    <td style={{ padding: '9px' }}>
                      <Badge
                        variant={
                          q.difficulty === 'Hard'
                            ? 'coral'
                            : q.difficulty === 'Medium'
                              ? 'warning'
                              : 'success'
                        }
                        size="sm"
                      >
                        {q.difficulty}
                      </Badge>
                    </td>
                    <td style={{ padding: '9px' }}>{q.domain}</td>
                    <td style={{ padding: '9px' }}>
                      <Badge variant="neutral" size="sm">
                        {q.questionType}
                      </Badge>
                    </td>
                    <td style={{ padding: '9px' }}>
                      <Badge
                        variant={
                          q.status === 'APPROVED'
                            ? 'success'
                            : q.status === 'REJECTED'
                              ? 'coral'
                              : 'neutral'
                        }
                        size="sm"
                      >
                        {q.status}
                      </Badge>
                    </td>
                    <td style={{ padding: '9px' }}>
                      {!Array.isArray(q.mappedSets) || q.mappedSets.length === 0 ? (
                        <span
                          style={{
                            fontSize: '12px',
                            color: 'var(--aiims-token-sky-accent, #2563eb)',
                            fontWeight: 600,
                          }}
                        >
                          Unmapped
                        </span>
                      ) : (
                        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                          {q.mappedSets.map((ms) => (
                            <Badge key={ms.id} variant="purple" size="sm">
                              {ms.difficulty} #{ms.setNumber}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: '9px' }}>
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <Button
                          variant="outline"
                          size="sm"
                          icon={<Edit3 size={12} />}
                          onClick={() => {
                            setEditingQuestion(q);
                            setCmsTab('editor');
                          }}
                        >
                          Edit
                        </Button>
                        {selectedSet && (
                          <Button
                            variant="secondary"
                            size="sm"
                            icon={<Link2 size={12} />}
                            title={`Attach to ${selectedSet.title}`}
                            onClick={() => handleAttachSelectedQuestions([q.questionId])}
                          >
                            + Set
                          </Button>
                        )}
                        <Button
                          variant="outline"
                          size="sm"
                          icon={<Trash2 size={12} />}
                          title="Move question to Recycle Bin"
                          onClick={() => handleDeleteBankQuestion(q)}
                        >
                          Delete
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
                {dashboard.questions.items.length === 0 && (
                  <tr>
                    <td
                      colSpan={7}
                      style={{
                        padding: '24px',
                        textAlign: 'center',
                        color: 'var(--aiims-text-muted, #64748b)',
                      }}
                    >
                      No Focus questions matched the current search and filter criteria.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Server-Side Pagination Controls */}
          <div
            style={{
              marginTop: '14px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '10px',
              fontSize: '12.5px',
              color: 'var(--aiims-text-secondary, #64748b)',
            }}
          >
            <span>
              Showing page <strong>{dashboard.questions.page}</strong> of{' '}
              <strong>{dashboard.questions.totalPages}</strong> ({dashboard.questions.total}{' '}
              matching records)
            </span>
            <div style={{ display: 'flex', gap: '6px' }}>
              <Button
                variant="outline"
                size="sm"
                disabled={dashboard.questions.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={dashboard.questions.page >= dashboard.questions.totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        </Surface>
      )}

      {/* TAB 2: QUESTION SET EDITOR */}
      {cmsTab === 'sets' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          {/* Independent Difficulty Filter for Unlimited Sets */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
              <span
                style={{
                  fontSize: '12.5px',
                  fontWeight: 700,
                  color: 'var(--aiims-text-secondary, #64748b)',
                }}
              >
                Filter Sets:
              </span>
              {(['ALL', 'Easy', 'Medium', 'Hard'] as const).map((tier) => (
                <Button
                  key={tier}
                  size="sm"
                  variant={setEditorDifficultyFilter === tier ? 'primary' : 'outline'}
                  onClick={() => setSetEditorDifficultyFilter(tier)}
                >
                  {tier === 'ALL'
                    ? `All (${sets.length})`
                    : `${tier} (${sets.filter((s) => s.difficulty === tier).length})`}
                </Button>
              ))}
            </div>
            <span style={{ fontSize: '12px', color: 'var(--aiims-text-muted, #64748b)' }}>
              Unlimited Easy, Medium &amp; Hard sets supported (10 questions per set standard).
            </span>
          </div>

          {/* Sets Cards Grid */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
              gap: '12px',
            }}
          >
            {sets
              .filter(
                (s) =>
                  setEditorDifficultyFilter === 'ALL' || s.difficulty === setEditorDifficultyFilter
              )
              .map((s) => {
                const isSel = s.id === selectedSet?.id;
                const isComplete = s.questions.length >= QUESTIONS_PER_SET;
                return (
                  <div
                    key={s.id}
                    style={{
                      padding: '14px',
                      borderRadius: '12px',
                      border: isSel
                        ? '2px solid #7c3aed'
                        : '1px solid var(--aiims-border-card, #e2e8f0)',
                      backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <Badge
                        variant={
                          s.difficulty === 'Hard'
                            ? 'coral'
                            : s.difficulty === 'Medium'
                              ? 'warning'
                              : 'success'
                        }
                        size="sm"
                      >
                        {s.difficulty} · #{s.setNumber}
                      </Badge>
                      <Badge variant={s.isPublished ? 'success' : 'neutral'} size="sm">
                        {s.isPublished ? 'Published' : 'Draft'}
                      </Badge>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedSetId(s.id)}
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: 0,
                        textAlign: 'left',
                        fontSize: '15px',
                        fontWeight: 800,
                        cursor: 'pointer',
                        color: 'var(--aiims-text-heading, #0f172a)',
                      }}
                    >
                      {s.title}
                    </button>
                    <div
                      style={{ fontSize: '12px', color: 'var(--aiims-text-secondary, #64748b)' }}
                    >
                      {s.category || 'General Practice'} ·{' '}
                      <strong
                        style={{
                          color: isComplete
                            ? 'var(--aiims-token-mint-accent, #059669)'
                            : 'var(--aiims-token-sunshine-accent, #d97706)',
                        }}
                      >
                        {s.questions.length}/10 Questions
                      </strong>{' '}
                      · {Math.round(s.durationSeconds / 60)} min · {s._count?.attempts ?? 0}{' '}
                      attempts
                    </div>
                    {!isComplete && s.isPublished && (
                      <div
                        role="note"
                        style={{
                          display: 'flex',
                          alignItems: 'flex-start',
                          gap: '6px',
                          padding: '7px 9px',
                          borderRadius: '8px',
                          fontSize: '12px',
                          lineHeight: 1.4,
                          backgroundColor: 'var(--aiims-card-amber-bg, #fef3c7)',
                          color: 'var(--aiims-card-amber-text, #92400e)',
                        }}
                      >
                        <AlertCircle size={14} style={{ flexShrink: 0, marginTop: '1px' }} />
                        <span>
                          Incomplete – hidden from learners. Add{' '}
                          {QUESTIONS_PER_SET - s.questions.length} more question(s) to make it
                          available, or unpublish it.
                        </span>
                      </div>
                    )}
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      <Button
                        variant="outline"
                        size="sm"
                        icon={<Eye size={13} />}
                        onClick={() => handleOpenPreview(s.id)}
                      >
                        Preview
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        icon={<Edit3 size={13} />}
                        onClick={() => startEditSet(s)}
                      >
                        Edit
                      </Button>
                      <Button
                        variant={s.isPublished ? 'secondary' : 'primary'}
                        size="sm"
                        icon={s.isPublished ? <Lock size={13} /> : <Globe size={13} />}
                        onClick={() => handleTogglePublish(s)}
                      >
                        {s.isPublished ? 'Unpublish' : 'Publish'}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        icon={<Trash2 size={13} />}
                        title="Move Focus set to Permanent Recycle Bin"
                        onClick={() => handleDeleteFocusSet(s)}
                      >
                        Delete
                      </Button>
                    </div>
                  </div>
                );
              })}
          </div>

          {/* Create / Edit Set Form + Attach Existing Questions */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
              gap: '16px',
            }}
          >
            <Surface variant="bordered" radius="lg" padding="md">
              <form
                onSubmit={handleSaveSet}
                style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}
              >
                <div
                  style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                >
                  <div
                    style={{
                      fontSize: '15px',
                      fontWeight: 800,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <Target size={16} />
                    {editingSetId ? 'Edit Focus Question Set' : 'Create Focus Question Set (Draft)'}
                  </div>
                  {editingSetId && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setEditingSetId(null);
                        setSetTitle('');
                        setSetDesc('');
                      }}
                    >
                      New Set Mode
                    </Button>
                  )}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 90px 90px', gap: '8px' }}>
                  <select
                    aria-label="Set difficulty"
                    value={setDifficulty}
                    onChange={(e) => setSetDifficulty(e.target.value as FocusChallengeTier)}
                    style={selectStyle}
                  >
                    <option value="Easy">Easy</option>
                    <option value="Medium">Medium</option>
                    <option value="Hard">Hard</option>
                  </select>
                  <input
                    aria-label="Set number"
                    type="number"
                    min={1}
                    value={setNumber}
                    onChange={(e) => setSetNumber(Number(e.target.value))}
                    placeholder="Set #"
                    style={selectStyle}
                  />
                  <input
                    aria-label="Duration in minutes"
                    type="number"
                    min={1}
                    max={120}
                    value={setDurationMin}
                    onChange={(e) => setSetDurationMin(Number(e.target.value))}
                    placeholder="Min"
                    style={selectStyle}
                  />
                </div>
                <select
                  aria-label="Set domain"
                  value={setCategory}
                  onChange={(e) => setSetCategory(e.target.value)}
                  style={selectStyle}
                >
                  {availableDomains.map((d) => (
                    <option key={d} value={d}>
                      Domain: {d}
                    </option>
                  ))}
                  <option value="General Practice">Domain: General Practice</option>
                </select>
                <input
                  aria-label="Set title"
                  required
                  placeholder="Set Title (e.g., Easy Practice Set 3)"
                  value={setTitle}
                  onChange={(e) => setSetTitle(e.target.value)}
                  style={selectStyle}
                />
                <input
                  aria-label="Set description"
                  placeholder="Description"
                  value={setDesc}
                  onChange={(e) => setSetDesc(e.target.value)}
                  style={selectStyle}
                />
                <Button type="submit" variant="primary" size="sm" icon={<Plus size={14} />}>
                  {editingSetId ? 'Save Set Changes' : 'Create Set as Draft'}
                </Button>
              </form>
            </Surface>

            {/* Attach Existing Approved QuestionBank Questions */}
            {selectedSet && (
              <Surface variant="bordered" radius="lg" padding="md">
                <div style={{ fontSize: '15px', fontWeight: 800, marginBottom: '8px' }}>
                  Add Existing Questions to &ldquo;{selectedSet.title}&rdquo;
                </div>
                <p
                  style={{
                    margin: '0 0 10px',
                    fontSize: '12px',
                    color: 'var(--aiims-text-secondary, #64748b)',
                  }}
                >
                  Only APPROVED questions can be published. Duplicate mappings within the same set
                  are blocked automatically.
                </p>
                <div
                  style={{ marginBottom: '8px', display: 'flex', gap: '8px', alignItems: 'center' }}
                >
                  <input
                    aria-label="Search approved questions by title or domain..."
                    placeholder="Search approved questions by title or domain..."
                    value={pickerInput}
                    onChange={(e) => setPickerInput(e.target.value)}
                    style={{ ...selectStyle, flex: 1 }}
                  />
                </div>
                <div
                  style={{
                    maxHeight: '190px',
                    overflowY: 'auto',
                    border: '1px solid var(--aiims-border-card, #e2e8f0)',
                    borderRadius: '8px',
                    padding: '6px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                  }}
                >
                  {bankPickerQuestions.map((qb) => {
                    const alreadyInSet = selectedSet.questions.some(
                      (sq) => sq.questionId === qb.questionId
                    );
                    const checked = selectedAttachIds.includes(qb.questionId);
                    return (
                      <label
                        key={qb.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px',
                          padding: '5px 8px',
                          borderRadius: '6px',
                          fontSize: '12.5px',
                          opacity: alreadyInSet ? 0.55 : 1,
                          cursor: alreadyInSet ? 'not-allowed' : 'pointer',
                        }}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <input
                            type="checkbox"
                            disabled={alreadyInSet}
                            checked={checked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedAttachIds([...selectedAttachIds, qb.questionId]);
                              } else {
                                setSelectedAttachIds(
                                  selectedAttachIds.filter((id) => id !== qb.questionId)
                                );
                              }
                            }}
                          />
                          <span>
                            <strong>{qb.title}</strong> ({qb.difficulty} · {qb.domain})
                          </span>
                        </span>
                        {alreadyInSet && (
                          <Badge variant="neutral" size="sm">
                            Mapped
                          </Badge>
                        )}
                      </label>
                    );
                  })}
                </div>
                <div
                  style={{
                    marginTop: '10px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <Button
                    variant="outline"
                    size="sm"
                    icon={<Plus size={13} />}
                    onClick={() => {
                      setEditingQuestion(null);
                      setCmsTab('editor');
                    }}
                  >
                    Create New Question
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={selectedAttachIds.length === 0}
                    icon={<Link2 size={13} />}
                    onClick={() => handleAttachSelectedQuestions(selectedAttachIds)}
                  >
                    Attach Selected ({selectedAttachIds.length})
                  </Button>
                </div>
              </Surface>
            )}
          </div>

          {/* Selected Set Question List + Reorder Controls */}
          {selectedSet && (
            <Surface variant="bordered" radius="lg" padding="md">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '10px',
                  marginBottom: '12px',
                }}
              >
                <div>
                  <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800 }}>
                    {selectedSet.title} — Active Questions ({selectedSet.questions.length} / 10)
                  </h3>
                  <div style={{ fontSize: '12px', color: 'var(--aiims-text-secondary, #64748b)' }}>
                    {selectedSet.questions.length === 10
                      ? 'Complete 10-question set ready for publication.'
                      : `Incomplete set (${selectedSet.questions.length}/10): can be saved as Draft; publish requires 10 active approved questions.`}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <Badge variant="purple" size="sm">
                    {selectedSet.difficulty}
                  </Badge>
                  <Badge variant={selectedSet.isPublished ? 'success' : 'neutral'} size="sm">
                    {selectedSet.isPublished ? 'Published' : 'Draft'}
                  </Badge>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {selectedSet.questions.map((q, idx) => (
                  <div
                    key={q.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '10px 12px',
                      borderRadius: '8px',
                      border: '1px solid var(--aiims-border-card, #e2e8f0)',
                      gap: '10px',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: '13.5px', fontWeight: 700 }}>
                        {idx + 1}. {q.title}{' '}
                        <Badge variant="neutral" size="sm">
                          {q.questionType}
                        </Badge>{' '}
                        {q.question?.status && (
                          <Badge
                            variant={q.question.status === 'APPROVED' ? 'success' : 'warning'}
                            size="sm"
                          >
                            {q.question.status}
                          </Badge>
                        )}
                      </div>
                      <div
                        style={{ fontSize: '12px', color: 'var(--aiims-text-secondary, #64748b)' }}
                      >
                        {q.questionType === 'MCQ'
                          ? `Correct: ${q.correctOptionId || 'N/A'} · ${(q.options || []).length} options`
                          : `QuestionBank ID: ${q.questionId || 'Custom Prompt'}`}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={idx === 0}
                        onClick={() => handleMoveQuestion(idx, -1)}
                        title="Move Up"
                        icon={<ArrowUp size={13} />}
                      >
                        Up
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={idx === selectedSet.questions.length - 1}
                        onClick={() => handleMoveQuestion(idx, 1)}
                        title="Move Down"
                        icon={<ArrowDown size={13} />}
                      >
                        Down
                      </Button>
                      <button
                        aria-label="Remove from set (historical attempts preserved)"
                        type="button"
                        onClick={() => handleRemoveFromSet(q.id, q.title)}
                        title="Remove from set (historical attempts preserved)"
                        style={{
                          border: 'none',
                          background: 'none',
                          color: 'var(--aiims-token-coral-accent, #dc2626)',
                          cursor: 'pointer',
                          padding: '6px',
                        }}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                ))}
                {selectedSet.questions.length === 0 && (
                  <div
                    style={{
                      padding: '18px',
                      textAlign: 'center',
                      color: 'var(--aiims-text-muted, #64748b)',
                      fontSize: '13px',
                    }}
                  >
                    No questions mapped to this set yet. Attach questions above or create a new
                    question.
                  </div>
                )}
              </div>
            </Surface>
          )}
        </div>
      )}

      {/* TAB 3: QUESTION CREATION & EDIT EDITOR */}
      {cmsTab === 'editor' && (
        <AdminFocusQuestionEditor
          editingQuestion={editingQuestion}
          availableDomains={availableDomains}
          availableSets={setSelectOptions}
          onDirty={() => setSuccessMsg(null)}
          onCancelEdit={() => setEditingQuestion(null)}
          onSaved={async (msg) => {
            setSuccessMsg(msg);
            setEditingQuestion(null);
            await loadAll();
          }}
        />
      )}

      {/* TAB 4: BULK IMPORT WORKFLOW */}
      {cmsTab === 'import' && (
        <AdminFocusBulkImportView
          availableSets={setSelectOptions}
          onImported={async (msg) => {
            setSuccessMsg(msg);
            await loadAll();
          }}
        />
      )}

      {/* Preview Set Modal */}
      {previewSet && (
        <ModalOverlay
          onClose={() => setPreviewSet(null)}
          label={`Admin Preview: ${previewSet.title}`}
          zIndex={90}
        >
          <Surface variant="bordered" radius="lg" padding="lg">
            <div
              style={{
                width: 'min(760px, 92vw)',
                maxHeight: '85vh',
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <div
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800 }}>
                  Admin Preview: {previewSet.title} ({previewSet.difficulty} ·{' '}
                  {previewSet.questions.length}/10)
                </h3>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPreviewSet(null)}
                  icon={<X size={14} />}
                >
                  Close
                </Button>
              </div>
              {previewSet.questions.map((q, idx) => (
                <div
                  key={q.id}
                  style={{
                    padding: '12px',
                    borderRadius: '10px',
                    border: '1px solid var(--aiims-border-card, #e2e8f0)',
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: '14px' }}>
                    {idx + 1}. {q.title} ({q.questionType})
                  </div>
                  <div
                    style={{
                      fontSize: '13px',
                      marginTop: '4px',
                      color: 'var(--aiims-text-secondary, #64748b)',
                    }}
                  >
                    {q.promptText}
                  </div>
                  {q.questionType === 'MCQ' && (
                    <div
                      style={{
                        fontSize: '12.5px',
                        marginTop: '6px',
                        color: 'var(--aiims-token-mint-accent, #059669)',
                      }}
                    >
                      Correct Option: <strong>{q.correctOptionId}</strong> · {q.explanation}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Surface>
        </ModalOverlay>
      )}
    </div>
  );
};
