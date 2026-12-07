import React, { useState, useEffect } from 'react';
import {
  BookOpen,
  Search,
  Plus,
  RefreshCw,
  Edit2,
  Archive,
  CheckCircle2,
  AlertCircle,
  X,
  Eye,
  SlidersHorizontal,
  ChevronRight,
  Layers,
  Sparkles,
  Award,
  Users,
  Copy,
  Trash2,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';

export interface QuestionBankItem {
  id: string;
  questionId: string;
  topic: string;
  level: 'Easy' | 'Medium' | 'Hard';
  track: string;
  title: string;
  promptText: string;
  hint?: string;
  testScenario: string;
  expectedCriteria: string[];
  scoringRubric: Array<{ criterion: string; maxScore: number; description: string }>;
  source: string;
  status: string;
  version: number;
  assignmentsCount?: number;
  attemptsCount?: number;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNotes?: string;
  createdAt: string;
}

export const AdminQuestionBankView: React.FC = () => {
  const [questions, setQuestions] = useState<QuestionBankItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);

  // Filters
  const [moduleFilter, setModuleFilter] = useState<'ALL' | 'CLARITY' | 'FOCUS'>('ALL');
  const [levelFilter, setLevelFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Selected for Preview Drawer
  const [selectedQuestion, setSelectedQuestion] = useState<QuestionBankItem | null>(null);

  // Modal State
  const [showModal, setShowModal] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState<QuestionBankItem | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formTopic, setFormTopic] = useState('Understanding');
  const [formLevel, setFormLevel] = useState<'Easy' | 'Medium' | 'Hard'>('Easy');
  const [formTrack, setFormTrack] = useState('General');
  const [formPromptText, setFormPromptText] = useState('');
  const [formHint, setFormHint] = useState('');
  const [formTestScenario, setFormTestScenario] = useState('');
  const [formCriteria, setFormCriteria] = useState('');
  const [rubricItems, setRubricItems] = useState<
    Array<{ criterion: string; maxScore: number; description: string }>
  >([
    {
      criterion: 'Accuracy & Core Concept',
      maxScore: 50,
      description: 'Direct precision and correct identification',
    },
    {
      criterion: 'Reasoning & Clarity',
      maxScore: 50,
      description: 'Clear structured explanation without fluff',
    },
  ]);
  const [submitting, setSubmitting] = useState(false);

  const fetchQuestions = async () => {
    setLoading(true);
    setErrorBanner(null);
    try {
      const res = await apiClient.adminListQuestions({
        level: levelFilter !== 'ALL' ? levelFilter : undefined,
        status: statusFilter !== 'ALL' ? statusFilter : undefined,
        search: searchQuery.trim() || undefined,
      });

      if (res && Array.isArray(res.questions)) {
        setQuestions(res.questions);
      } else {
        setErrorBanner(res?.error || 'Failed to fetch Question Bank.');
      }
    } catch (err: any) {
      setErrorBanner(err.message || 'Error communicating with Question Bank server.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchQuestions();
  }, [levelFilter, statusFilter]);

  // Client-side module filtering (Clarity topics vs Focus topics)
  const clarityTopics = ['understanding', 'workflow', 'ai agents', 'checking ai', 'prompting'];
  const focusTopics = ['prompt engineering', 'evaluation & auditing', 'agentic systems'];

  const filteredQuestions = questions.filter((q) => {
    if (moduleFilter === 'CLARITY') {
      return (
        clarityTopics.some((t) => q.topic.toLowerCase().includes(t)) ||
        q.questionId.toLowerCase().includes('clarity') ||
        q.questionId.toLowerCase().includes('qb-check') ||
        q.questionId.toLowerCase().includes('qb-wf') ||
        q.questionId.toLowerCase().includes('qb-agt')
      );
    }
    if (moduleFilter === 'FOCUS') {
      return (
        focusTopics.some((t) => q.topic.toLowerCase().includes(t)) ||
        q.questionId.toLowerCase().includes('focus')
      );
    }
    return true;
  });

  const handleOpenCreateModal = () => {
    setEditingQuestion(null);
    setFormTitle('');
    setFormTopic('Understanding');
    setFormLevel('Easy');
    setFormTrack('General');
    setFormPromptText('');
    setFormHint('');
    setFormTestScenario('');
    setFormCriteria('');
    setRubricItems([
      {
        criterion: 'Accuracy & Core Concept',
        maxScore: 50,
        description: 'Direct precision and correct identification',
      },
      {
        criterion: 'Reasoning & Clarity',
        maxScore: 50,
        description: 'Clear structured explanation without fluff',
      },
    ]);
    setShowModal(true);
  };

  const handleOpenEditModal = (q: QuestionBankItem) => {
    setEditingQuestion(q);
    setFormTitle(q.title);
    setFormTopic(q.topic);
    setFormLevel(q.level);
    setFormTrack(q.track);
    setFormPromptText(q.promptText);
    setFormHint(q.hint || '');
    setFormTestScenario(q.testScenario || '');
    setFormCriteria((q.expectedCriteria || []).join('\n'));
    setRubricItems(
      Array.isArray(q.scoringRubric) && q.scoringRubric.length > 0
        ? q.scoringRubric
        : [{ criterion: 'Core Evaluation', maxScore: 100, description: 'Overall task execution' }]
    );
    setShowModal(true);
  };

  const handleSaveQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim() || !formPromptText.trim() || !formTestScenario.trim()) {
      setErrorBanner('Title, Prompt Instructions, and Test Scenario are required.');
      return;
    }

    setSubmitting(true);
    setErrorBanner(null);

    const payload = {
      title: formTitle.trim(),
      topic: formTopic.trim(),
      level: formLevel,
      track: formTrack,
      promptText: formPromptText.trim(),
      hint: formHint.trim() || undefined,
      testScenario: formTestScenario.trim(),
      expectedCriteria: formCriteria
        .split('\n')
        .map((c) => c.trim())
        .filter(Boolean),
      scoringRubric: rubricItems,
      status: 'APPROVED',
    };

    try {
      if (editingQuestion) {
        const res = await apiClient.adminUpdateQuestion(editingQuestion.questionId, payload);
        if (res && res.success) {
          setSuccessBanner(
            `Question '${formTitle}' updated to version ${(editingQuestion.version || 1) + 1}.`
          );
          setShowModal(false);
          fetchQuestions();
        } else {
          setErrorBanner(res?.error || 'Failed to update question.');
        }
      } else {
        const res = await apiClient.adminCreateQuestion(payload);
        if (res && res.success) {
          setSuccessBanner(`Question '${formTitle}' created and published to Question Bank.`);
          setShowModal(false);
          fetchQuestions();
        } else {
          setErrorBanner(res?.error || 'Failed to create question.');
        }
      }
    } catch (err: any) {
      if (err.status === 409 || err.message?.includes('already exists')) {
        setErrorBanner(
          'Duplicate Question Validation: A question with this title or prompt instructions already exists.'
        );
      } else {
        setErrorBanner(err.message || 'Error saving question to database.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (q: QuestionBankItem) => {
    const nextStatus = q.status === 'APPROVED' || q.status === 'ACTIVE' ? 'INACTIVE' : 'APPROVED';
    const actionLabel = nextStatus === 'INACTIVE' ? 'archive' : 'publish';
    if (!window.confirm(`Are you sure you want to ${actionLabel} question '${q.title}'?`)) return;

    try {
      const res = await apiClient.adminUpdateQuestionStatus(
        q.questionId,
        nextStatus,
        `Status changed to ${nextStatus} by Administrator`
      );
      if (res && res.success) {
        setSuccessBanner(`Question '${q.title}' marked as ${nextStatus}.`);
        fetchQuestions();
        if (selectedQuestion?.questionId === q.questionId) {
          setSelectedQuestion({ ...selectedQuestion, status: nextStatus });
        }
      } else {
        setErrorBanner(res?.error || `Failed to ${actionLabel} question.`);
      }
    } catch (err: any) {
      setErrorBanner(err.message || 'Error updating question status.');
    }
  };

  const handleSoftDeleteQuestion = async (q: QuestionBankItem) => {
    if (
      !window.confirm(
        `Move question '${q.title}' to the Permanent Recycle Bin? Historical student attempts remain preserved.`
      )
    ) {
      return;
    }
    try {
      const res = await apiClient.adminDeleteQuestionBankItem(q.questionId);
      if (res && res.success) {
        setSuccessBanner(`Question '${q.title}' moved to Permanent Recycle Bin.`);
        if (selectedQuestion?.questionId === q.questionId) {
          setSelectedQuestion(null);
        }
        fetchQuestions();
      } else {
        setErrorBanner(res?.error || 'Failed to move question to Recycle Bin.');
      }
    } catch (err: any) {
      setErrorBanner(err.message || 'Error moving question to Recycle Bin.');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Header Bar */}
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
              margin: '0 0 4px',
              fontSize: '20px',
              fontWeight: 800,
              color: 'var(--aiims-text-heading, #0f172a)',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <BookOpen size={22} style={{ color: '#0284c7' }} />
            Authoritative Question Bank (Clarity &amp; Focus)
          </h2>
          <p style={{ margin: 0, fontSize: '13px', color: '#64748b' }}>
            Manage approved sets, duplicate validation, scoring rubrics, versioning, and learner
            usage telemetry.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '8px' }}>
          <Button
            variant="ghost"
            size="sm"
            onClick={fetchQuestions}
            icon={<RefreshCw size={14} className={loading ? 'animate-spin' : ''} />}
          >
            Refresh
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={handleOpenCreateModal}
            icon={<Plus size={14} />}
          >
            Create New Question
          </Button>
        </div>
      </div>

      {/* Banners */}
      {errorBanner && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '8px',
            backgroundColor: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#991b1b',
            fontSize: '13px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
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
            padding: '12px 16px',
            borderRadius: '8px',
            backgroundColor: '#ecfdf5',
            border: '1px solid #a7f3d0',
            color: '#065f46',
            fontSize: '13px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <CheckCircle2 size={16} />
            <span>{successBanner}</span>
          </div>
          <button
            onClick={() => setSuccessBanner(null)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#065f46' }}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Filter Ribbon */}
      <Surface variant="bordered" padding="md">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          {/* Module Switcher */}
          <div style={{ display: 'flex', gap: '6px' }}>
            <button
              onClick={() => setModuleFilter('ALL')}
              style={{
                padding: '6px 12px',
                borderRadius: '6px',
                border: '1px solid #cbd5e1',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
                backgroundColor: moduleFilter === 'ALL' ? '#0f172a' : '#ffffff',
                color: moduleFilter === 'ALL' ? '#ffffff' : '#475569',
              }}
            >
              All Sets ({questions.length})
            </button>
            <button
              onClick={() => setModuleFilter('CLARITY')}
              style={{
                padding: '6px 12px',
                borderRadius: '6px',
                border: '1px solid #cbd5e1',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
                backgroundColor: moduleFilter === 'CLARITY' ? '#0284c7' : '#ffffff',
                color: moduleFilter === 'CLARITY' ? '#ffffff' : '#475569',
              }}
            >
              Clarity Lab (30 Sets)
            </button>
            <button
              onClick={() => setModuleFilter('FOCUS')}
              style={{
                padding: '6px 12px',
                borderRadius: '6px',
                border: '1px solid #cbd5e1',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
                backgroundColor: moduleFilter === 'FOCUS' ? '#7c3aed' : '#ffffff',
                color: moduleFilter === 'FOCUS' ? '#ffffff' : '#475569',
              }}
            >
              Focus Lab (Dynamic Sets)
            </button>
          </div>

          {/* Difficulty & Status Selectors */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <select
              value={levelFilter}
              onChange={(e) => setLevelFilter(e.target.value)}
              style={{
                padding: '6px 10px',
                borderRadius: '6px',
                border: '1px solid #cbd5e1',
                fontSize: '12px',
                outline: 'none',
              }}
            >
              <option value="ALL">All Difficulties</option>
              <option value="Easy">Easy Tier</option>
              <option value="Medium">Medium Tier</option>
              <option value="Hard">Hard Tier</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              style={{
                padding: '6px 10px',
                borderRadius: '6px',
                border: '1px solid #cbd5e1',
                fontSize: '12px',
                outline: 'none',
              }}
            >
              <option value="ALL">All Statuses</option>
              <option value="APPROVED">Published / Active</option>
              <option value="INACTIVE">Archived / Inactive</option>
              <option value="DRAFT">Drafts</option>
            </select>

            {/* Search Input */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <div style={{ position: 'relative' }}>
                <Search
                  size={14}
                  style={{
                    position: 'absolute',
                    left: '10px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: '#94a3b8',
                  }}
                />
                <input
                  type="text"
                  placeholder="Search title, prompt, or ID..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && fetchQuestions()}
                  style={{
                    padding: '6px 10px 6px 30px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    fontSize: '12px',
                    outline: 'none',
                    width: '210px',
                  }}
                />
              </div>
              <Button variant="secondary" size="sm" onClick={fetchQuestions}>
                Search
              </Button>
            </div>
          </div>
        </div>
      </Surface>

      {/* Main Table & Preview Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: selectedQuestion ? '1fr 440px' : '1fr',
          gap: '16px',
        }}
      >
        {/* Questions Table */}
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
                  <th style={{ padding: '12px 16px', fontWeight: 700 }}>Question Title &amp; ID</th>
                  <th style={{ padding: '12px 16px', fontWeight: 700 }}>Topic / Category</th>
                  <th style={{ padding: '12px 16px', fontWeight: 700 }}>Difficulty</th>
                  <th style={{ padding: '12px 16px', fontWeight: 700 }}>Version</th>
                  <th style={{ padding: '12px 16px', fontWeight: 700 }}>Learner Usage</th>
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
                      colSpan={7}
                      style={{ padding: '40px', textAlign: 'center', color: '#64748b' }}
                    >
                      Loading Question Bank catalog...
                    </td>
                  </tr>
                ) : filteredQuestions.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      style={{ padding: '40px', textAlign: 'center', color: '#64748b' }}
                    >
                      No questions matched the active filters.
                    </td>
                  </tr>
                ) : (
                  filteredQuestions.map((q) => {
                    const isSelected = selectedQuestion?.questionId === q.questionId;
                    return (
                      <tr
                        key={q.questionId}
                        onClick={() => setSelectedQuestion(q)}
                        style={{
                          borderBottom: '1px solid #f1f5f9',
                          backgroundColor: isSelected ? '#f0f9ff' : 'transparent',
                          cursor: 'pointer',
                          transition: 'background 0.15s ease',
                        }}
                      >
                        <td style={{ padding: '12px 16px' }}>
                          <div style={{ fontWeight: 700, color: '#0f172a' }}>{q.title}</div>
                          <div
                            style={{ fontSize: '11px', color: '#64748b', fontFamily: 'monospace' }}
                          >
                            {q.questionId}
                          </div>
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <span
                            style={{
                              padding: '2px 8px',
                              borderRadius: '4px',
                              backgroundColor: '#f1f5f9',
                              color: '#334155',
                              fontSize: '11.5px',
                              fontWeight: 600,
                            }}
                          >
                            {q.topic}
                          </span>
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <Badge
                            variant={
                              q.level === 'Easy'
                                ? 'success'
                                : q.level === 'Medium'
                                  ? 'warning'
                                  : 'coral'
                            }
                            size="sm"
                          >
                            {q.level}
                          </Badge>
                        </td>
                        <td style={{ padding: '12px 16px', color: '#475569', fontWeight: 600 }}>
                          v{q.version || 1}
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '6px',
                              fontSize: '12px',
                              color: '#64748b',
                            }}
                          >
                            <Users size={13} />
                            <span>{q.assignmentsCount ?? 0} assigned</span>
                            <span>•</span>
                            <span>{q.attemptsCount ?? 0} attempts</span>
                          </div>
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <Badge
                            variant={
                              q.status === 'APPROVED' || q.status === 'ACTIVE'
                                ? 'primary'
                                : q.status === 'DRAFT'
                                  ? 'warning'
                                  : 'neutral'
                            }
                            size="sm"
                          >
                            {q.status}
                          </Badge>
                        </td>
                        <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                          <div
                            style={{ display: 'inline-flex', gap: '4px' }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              onClick={() => handleOpenEditModal(q)}
                              title="Edit Question"
                              style={{
                                padding: '4px 8px',
                                background: '#f8fafc',
                                border: '1px solid #cbd5e1',
                                borderRadius: '4px',
                                cursor: 'pointer',
                                color: '#334155',
                              }}
                            >
                              <Edit2 size={13} />
                            </button>
                            <button
                              onClick={() => handleToggleStatus(q)}
                              title={
                                q.status === 'APPROVED' || q.status === 'ACTIVE'
                                  ? 'Archive Question'
                                  : 'Publish Question'
                              }
                              style={{
                                padding: '4px 8px',
                                background: '#f8fafc',
                                border: '1px solid #cbd5e1',
                                borderRadius: '4px',
                                cursor: 'pointer',
                                color:
                                  q.status === 'APPROVED' || q.status === 'ACTIVE'
                                    ? '#b91c1c'
                                    : '#059669',
                              }}
                            >
                              <Archive size={13} />
                            </button>
                            <button
                              onClick={() => handleSoftDeleteQuestion(q)}
                              title="Move to Recycle Bin"
                              style={{
                                padding: '4px 8px',
                                background: '#f8fafc',
                                border: '1px solid #cbd5e1',
                                borderRadius: '4px',
                                cursor: 'pointer',
                                color: '#dc2626',
                              }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </Surface>

        {/* Selected Question Preview Drawer */}
        {selectedQuestion && (
          <Surface
            variant="bordered"
            padding="md"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
              maxHeight: '780px',
              overflowY: 'auto',
            }}
          >
            <div
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}
            >
              <div>
                <Badge variant="primary" size="sm" style={{ marginBottom: '4px' }}>
                  Preview: {selectedQuestion.questionId}
                </Badge>
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#0f172a' }}>
                  {selectedQuestion.title}
                </h3>
              </div>
              <button
                onClick={() => setSelectedQuestion(null)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8' }}
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <Badge variant="neutral" size="sm">
                Topic: {selectedQuestion.topic}
              </Badge>
              <Badge variant={selectedQuestion.level === 'Easy' ? 'success' : 'warning'} size="sm">
                Difficulty: {selectedQuestion.level}
              </Badge>
              <Badge variant="primary" size="sm">
                Version: v{selectedQuestion.version || 1}
              </Badge>
            </div>

            {/* Prompt Instructions */}
            <div>
              <div
                style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  color: '#64748b',
                  textTransform: 'uppercase',
                  marginBottom: '4px',
                }}
              >
                Prompt Instructions / Task
              </div>
              <div
                style={{
                  padding: '10px',
                  borderRadius: '6px',
                  backgroundColor: '#f8fafc',
                  fontSize: '12.5px',
                  lineHeight: 1.5,
                  border: '1px solid #e2e8f0',
                  color: '#1e293b',
                }}
              >
                {selectedQuestion.promptText}
              </div>
            </div>

            {/* Test Scenario / Visual Architecture Reference */}
            {selectedQuestion.testScenario && (
              <div>
                <div
                  style={{
                    fontSize: '11px',
                    fontWeight: 800,
                    color: '#64748b',
                    textTransform: 'uppercase',
                    marginBottom: '4px',
                  }}
                >
                  Execution Context &amp; Visual Architecture Reference
                </div>
                <div
                  style={{
                    padding: '10px',
                    borderRadius: '6px',
                    backgroundColor: '#eff6ff',
                    fontSize: '12px',
                    lineHeight: 1.5,
                    border: '1px solid #bfdbfe',
                    color: '#1e3a8a',
                    fontFamily: 'monospace',
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {selectedQuestion.testScenario}
                </div>
              </div>
            )}

            {/* Expected Criteria */}
            {selectedQuestion.expectedCriteria && selectedQuestion.expectedCriteria.length > 0 && (
              <div>
                <div
                  style={{
                    fontSize: '11px',
                    fontWeight: 800,
                    color: '#64748b',
                    textTransform: 'uppercase',
                    marginBottom: '4px',
                  }}
                >
                  Acceptance Criteria ({selectedQuestion.expectedCriteria.length})
                </div>
                <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '12px', color: '#334155' }}>
                  {selectedQuestion.expectedCriteria.map((crit, idx) => (
                    <li key={idx} style={{ marginBottom: '3px' }}>
                      {crit}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Scoring Rubric Breakdown */}
            {selectedQuestion.scoringRubric && selectedQuestion.scoringRubric.length > 0 && (
              <div>
                <div
                  style={{
                    fontSize: '11px',
                    fontWeight: 800,
                    color: '#64748b',
                    textTransform: 'uppercase',
                    marginBottom: '4px',
                  }}
                >
                  Scoring Rubric Breakdown (Total: 100 Points)
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {selectedQuestion.scoringRubric.map((r, i) => (
                    <div
                      key={i}
                      style={{
                        padding: '8px 10px',
                        borderRadius: '6px',
                        backgroundColor: '#f8fafc',
                        border: '1px solid #e2e8f0',
                        fontSize: '12px',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          fontWeight: 700,
                          color: '#0f172a',
                        }}
                      >
                        <span>{r.criterion}</span>
                        <span style={{ color: '#0284c7' }}>{r.maxScore} pts</span>
                      </div>
                      <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
                        {r.description}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Usage Telemetry */}
            <div
              style={{
                padding: '10px',
                borderRadius: '6px',
                backgroundColor: '#f1f5f9',
                fontSize: '12px',
                display: 'flex',
                justifyContent: 'space-around',
                textAlign: 'center',
              }}
            >
              <div>
                <div style={{ fontWeight: 800, fontSize: '14px', color: '#0f172a' }}>
                  {selectedQuestion.assignmentsCount ?? 0}
                </div>
                <div style={{ fontSize: '10.5px', color: '#64748b' }}>Assigned Learners</div>
              </div>
              <div>
                <div style={{ fontWeight: 800, fontSize: '14px', color: '#0f172a' }}>
                  {selectedQuestion.attemptsCount ?? 0}
                </div>
                <div style={{ fontSize: '10.5px', color: '#64748b' }}>Learner Attempts</div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '8px', marginTop: 'auto' }}>
              <Button
                variant="secondary"
                size="sm"
                icon={<Edit2 size={13} />}
                onClick={() => handleOpenEditModal(selectedQuestion)}
                style={{ flex: 1 }}
              >
                Edit Question
              </Button>
              <Button
                variant="ghost"
                size="sm"
                icon={<Archive size={13} />}
                onClick={() => handleToggleStatus(selectedQuestion)}
                style={{ flex: 1 }}
              >
                {selectedQuestion.status === 'APPROVED' || selectedQuestion.status === 'ACTIVE'
                  ? 'Archive'
                  : 'Publish'}
              </Button>
            </div>
          </Surface>
        )}
      </div>

      {/* Create / Edit Question Modal */}
      {showModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: '20px',
          }}
        >
          <div
            style={{
              backgroundColor: '#ffffff',
              borderRadius: '12px',
              maxWidth: '680px',
              width: '100%',
              maxHeight: '90vh',
              overflowY: 'auto',
              padding: '24px',
              boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '16px',
              }}
            >
              <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: '#0f172a' }}>
                {editingQuestion
                  ? `Edit Question: ${editingQuestion.questionId}`
                  : 'Create Question in Bank'}
              </h3>
              <button
                onClick={() => setShowModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8' }}
              >
                <X size={18} />
              </button>
            </div>

            <form
              onSubmit={handleSaveQuestion}
              style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
            >
              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '12px',
                    fontWeight: 700,
                    color: '#334155',
                    marginBottom: '4px',
                  }}
                >
                  Question Title *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g., Clinical Documentation Synthesis"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    fontSize: '13px',
                  }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
                <div>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '12px',
                      fontWeight: 700,
                      color: '#334155',
                      marginBottom: '4px',
                    }}
                  >
                    Topic *
                  </label>
                  <select
                    value={formTopic}
                    onChange={(e) => setFormTopic(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '6px',
                      border: '1px solid #cbd5e1',
                      fontSize: '13px',
                    }}
                  >
                    <option value="Understanding">Understanding (Clarity)</option>
                    <option value="Workflow">Workflow (Clarity)</option>
                    <option value="AI Agents">AI Agents (Clarity)</option>
                    <option value="Prompt Engineering">Prompt Engineering (Focus)</option>
                    <option value="Evaluation & Auditing">Evaluation &amp; Auditing (Focus)</option>
                    <option value="Agentic Systems">Agentic Systems (Focus)</option>
                  </select>
                </div>

                <div>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '12px',
                      fontWeight: 700,
                      color: '#334155',
                      marginBottom: '4px',
                    }}
                  >
                    Difficulty Tier *
                  </label>
                  <select
                    value={formLevel}
                    onChange={(e) => setFormLevel(e.target.value as any)}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '6px',
                      border: '1px solid #cbd5e1',
                      fontSize: '13px',
                    }}
                  >
                    <option value="Easy">Easy</option>
                    <option value="Medium">Medium</option>
                    <option value="Hard">Hard</option>
                  </select>
                </div>

                <div>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '12px',
                      fontWeight: 700,
                      color: '#334155',
                      marginBottom: '4px',
                    }}
                  >
                    Track
                  </label>
                  <select
                    value={formTrack}
                    onChange={(e) => setFormTrack(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '6px',
                      border: '1px solid #cbd5e1',
                      fontSize: '13px',
                    }}
                  >
                    <option value="General">General</option>
                    <option value="Coding">Coding</option>
                  </select>
                </div>
              </div>

              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '12px',
                    fontWeight: 700,
                    color: '#334155',
                    marginBottom: '4px',
                  }}
                >
                  Prompt Instructions * (What the learner must execute)
                </label>
                <textarea
                  required
                  rows={3}
                  placeholder="Detailed instructions for the learner..."
                  value={formPromptText}
                  onChange={(e) => setFormPromptText(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    fontSize: '13px',
                    resize: 'vertical',
                  }}
                />
              </div>

              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '12px',
                    fontWeight: 700,
                    color: '#334155',
                    marginBottom: '4px',
                  }}
                >
                  Test Scenario / Visual Architecture Reference *
                </label>
                <textarea
                  required
                  rows={3}
                  placeholder="Input context, technical obstacle, or architecture specification..."
                  value={formTestScenario}
                  onChange={(e) => setFormTestScenario(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    fontSize: '13px',
                    resize: 'vertical',
                    fontFamily: 'monospace',
                  }}
                />
              </div>

              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '12px',
                    fontWeight: 700,
                    color: '#334155',
                    marginBottom: '4px',
                  }}
                >
                  Acceptance Criteria (One per line)
                </label>
                <textarea
                  rows={2}
                  placeholder="Criterion 1&#10;Criterion 2"
                  value={formCriteria}
                  onChange={(e) => setFormCriteria(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    fontSize: '13px',
                    resize: 'vertical',
                  }}
                />
              </div>

              {/* Rubric Criteria Builder */}
              <div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: '6px',
                  }}
                >
                  <label style={{ fontSize: '12px', fontWeight: 700, color: '#334155' }}>
                    Scoring Rubric (Total:{' '}
                    {rubricItems.reduce((acc, r) => acc + (r.maxScore || 0), 0)} / 100 Points)
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setRubricItems([
                        ...rubricItems,
                        { criterion: 'New Criterion', maxScore: 25, description: '' },
                      ])
                    }
                    style={{
                      fontSize: '11px',
                      color: '#0284c7',
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      fontWeight: 700,
                    }}
                  >
                    + Add Criterion
                  </button>
                </div>
                {rubricItems.map((item, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 70px auto',
                      gap: '8px',
                      marginBottom: '6px',
                    }}
                  >
                    <input
                      type="text"
                      placeholder="Criterion name"
                      value={item.criterion}
                      onChange={(e) => {
                        const copy = [...rubricItems];
                        copy[idx].criterion = e.target.value;
                        setRubricItems(copy);
                      }}
                      style={{
                        padding: '6px 8px',
                        borderRadius: '4px',
                        border: '1px solid #cbd5e1',
                        fontSize: '12px',
                      }}
                    />
                    <input
                      type="number"
                      placeholder="Max"
                      value={item.maxScore}
                      onChange={(e) => {
                        const copy = [...rubricItems];
                        copy[idx].maxScore = parseInt(e.target.value, 10) || 0;
                        setRubricItems(copy);
                      }}
                      style={{
                        padding: '6px 8px',
                        borderRadius: '4px',
                        border: '1px solid #cbd5e1',
                        fontSize: '12px',
                      }}
                    />
                    {rubricItems.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setRubricItems(rubricItems.filter((_, i) => i !== idx))}
                        style={{
                          background: 'none',
                          border: 'none',
                          cursor: 'pointer',
                          color: '#ef4444',
                          padding: '0 4px',
                        }}
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  gap: '10px',
                  marginTop: '10px',
                }}
              >
                <Button type="button" variant="ghost" onClick={() => setShowModal(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" disabled={submitting}>
                  {submitting
                    ? 'Validating & Publishing...'
                    : editingQuestion
                      ? 'Update Question'
                      : 'Publish Question'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
