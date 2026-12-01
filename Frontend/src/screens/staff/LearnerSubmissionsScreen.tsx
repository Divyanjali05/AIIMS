import React, { useState, useEffect, useCallback } from 'react';
import {
  ArrowLeft,
  User,
  Mail,
  GraduationCap,
  Clock,
  CheckCircle,
  AlertCircle,
  Play,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  FileText,
  ExternalLink,
  Sparkles,
  Layers,
  Award,
  RefreshCw,
  Eye,
  Sliders,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { SubmissionItem, LearnerSubmissionsResponse } from '../../types';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';

interface LearnerSubmissionsScreenProps {
  learnerId: string;
  onBack: () => void;
  onReviewSubmission: (id: string) => void;
}

export const LearnerSubmissionsScreen: React.FC<LearnerSubmissionsScreenProps> = ({
  learnerId,
  onBack,
  onReviewSubmission,
}) => {
  const [data, setData] = useState<LearnerSubmissionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Active top tab: CLARITY vs FOCUS
  const [activeTab, setActiveTab] = useState<'CLARITY' | 'FOCUS'>('CLARITY');

  // Clarity Difficulty filter
  const [clarityDifficultyFilter, setClarityDifficultyFilter] = useState<
    'all' | 'easy' | 'medium' | 'hard'
  >('all');

  // Focus Section filter
  const [focusSectionFilter, setFocusSectionFilter] = useState<string>('all');

  // Expanded cards state map (submissionId -> boolean)
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});

  // Prompt running state
  const [executingSubId, setExecutingSubId] = useState<string | null>(null);
  const [executionOutputs, setExecutionOutputs] = useState<
    Record<
      string,
      { output: string; status: 'idle' | 'running' | 'success' | 'error'; error?: string }
    >
  >({});

  // Copied state
  const [copiedSubId, setCopiedSubId] = useState<string | null>(null);

  // Full answer modal
  const [modalSubmission, setModalSubmission] = useState<SubmissionItem | null>(null);

  const fetchLearnerData = useCallback(async () => {
    setLoading(true);
    setErrorBanner(null);
    try {
      const res = await apiClient.getLearnerSubmissions(learnerId);
      if (res && res.success) {
        setData(res);
        // Default expand first card if available
        const first = res.clarity[0] || res.focus[0];
        if (first) {
          const firstId = String(first.id || first._id);
          setExpandedCards({ [firstId]: true });
        }
      } else {
        setErrorBanner(res.error || 'Failed to load learner submissions.');
      }
    } catch (err: any) {
      setErrorBanner(err.message || 'Network error fetching learner submissions.');
    } finally {
      setLoading(false);
    }
  }, [learnerId]);

  useEffect(() => {
    fetchLearnerData();
  }, [fetchLearnerData]);

  const toggleExpand = (subId: string) => {
    setExpandedCards((prev) => ({
      ...prev,
      [subId]: !prev[subId],
    }));
  };

  const handleCopyPrompt = (subId: string, promptText: string) => {
    navigator.clipboard.writeText(promptText);
    setCopiedSubId(subId);
    setTimeout(() => {
      setCopiedSubId(null);
    }, 2000);
  };

  const handleRunPrompt = async (sub: SubmissionItem) => {
    const subId = String(sub.id || sub._id);
    const promptToRun = sub.userPrompt || sub.answerContent;
    if (!promptToRun) return;

    setExecutingSubId(subId);
    setExecutionOutputs((prev) => ({
      ...prev,
      [subId]: { output: '', status: 'running' },
    }));

    try {
      const res = await apiClient.executeEvaluatorPrompt(subId, {
        prompt: promptToRun,
        expectedOutputType: sub.outputRequirements,
      });

      if (res && res.success) {
        setExecutionOutputs((prev) => ({
          ...prev,
          [subId]: {
            output: res.output || 'Execution completed with empty output.',
            status: 'success',
          },
        }));
      } else {
        setExecutionOutputs((prev) => ({
          ...prev,
          [subId]: { output: '', status: 'error', error: res.error || 'Execution failed.' },
        }));
      }
    } catch (err: any) {
      setExecutionOutputs((prev) => ({
        ...prev,
        [subId]: { output: '', status: 'error', error: err.message || 'Execution error.' },
      }));
    } finally {
      setExecutingSubId(null);
    }
  };

  if (loading) {
    return (
      <div
        style={{ maxWidth: '1440px', margin: '0 auto', padding: '40px 20px', textAlign: 'center' }}
      >
        <RefreshCw
          size={28}
          className="aiims-spin"
          style={{ color: 'var(--aiims-primary, #6366f1)', marginBottom: '12px' }}
        />
        <p style={{ fontSize: '14px', color: 'var(--text-secondary, #64748b)' }}>
          Loading learner submissions...
        </p>
      </div>
    );
  }

  if (errorBanner || !data) {
    return (
      <div style={{ maxWidth: '1440px', margin: '0 auto', padding: '40px 20px' }}>
        <Button variant="outline" size="sm" onClick={onBack} icon={<ArrowLeft size={14} />}>
          Back to Learners Directory
        </Button>
        <div
          style={{
            marginTop: '24px',
            padding: '16px',
            backgroundColor: '#fef2f2',
            border: '1px solid #fecaca',
            borderRadius: '8px',
            color: '#b91c1c',
          }}
        >
          <AlertCircle size={18} style={{ verticalAlign: 'middle', marginRight: '8px' }} />
          {errorBanner || 'Learner could not be found.'}
        </div>
      </div>
    );
  }

  const { learner, stats, clarity, focus } = data;

  // Filter Clarity questions by difficulty
  const filteredClarity = clarity.filter((sub) => {
    if (clarityDifficultyFilter === 'all') return true;
    return (sub.difficulty || '').toLowerCase() === clarityDifficultyFilter;
  });

  // Filter Focus questions by section
  const availableFocusSections = Object.keys(stats.focusStats.sections || {});
  const filteredFocus = focus.filter((sub) => {
    if (focusSectionFilter === 'all') return true;
    return sub.sectionName === focusSectionFilter;
  });

  const getStatusBadge = (status: string) => {
    const s = (status || '').toLowerCase();
    if (s === 'submitted' || s === 'resubmitted') {
      return <Badge variant="warning">SUBMITTED</Badge>;
    }
    if (s === 'in_review' || s === 'claimed') {
      return <Badge variant="primary">IN_REVIEW</Badge>;
    }
    if (s === 'finalized' || s === 'accepted') {
      return <Badge variant="success">ACCEPTED</Badge>;
    }
    if (s === 'evaluated') {
      return <Badge variant="purple">EVALUATED</Badge>;
    }
    if (s === 'revision_requested') {
      return <Badge variant="coral">REVISION_REQUESTED</Badge>;
    }
    return <Badge variant="neutral">{status.toUpperCase()}</Badge>;
  };

  const getDifficultyBadge = (diff?: string) => {
    const d = (diff || 'Medium').toLowerCase();
    if (d === 'easy')
      return (
        <span
          style={{
            padding: '2px 8px',
            borderRadius: '4px',
            fontSize: '11px',
            fontWeight: 700,
            backgroundColor: '#ecfdf5',
            color: '#047857',
          }}
        >
          Easy
        </span>
      );
    if (d === 'hard')
      return (
        <span
          style={{
            padding: '2px 8px',
            borderRadius: '4px',
            fontSize: '11px',
            fontWeight: 700,
            backgroundColor: '#fef2f2',
            color: '#b91c1c',
          }}
        >
          Hard
        </span>
      );
    return (
      <span
        style={{
          padding: '2px 8px',
          borderRadius: '4px',
          fontSize: '11px',
          fontWeight: 700,
          backgroundColor: '#eff6ff',
          color: '#1d4ed8',
        }}
      >
        Medium
      </span>
    );
  };

  return (
    <div
      style={{
        maxWidth: '1440px',
        margin: '0 auto',
        padding: '24px 20px 48px 20px',
        boxSizing: 'border-box',
      }}
    >
      {/* Top Bar: Back Button */}
      <div style={{ marginBottom: '16px' }}>
        <Button variant="outline" size="sm" onClick={onBack} icon={<ArrowLeft size={14} />}>
          Back to Learners Directory
        </Button>
      </div>

      {/* Learner Profile Header */}
      <Surface
        style={{
          padding: '24px',
          marginBottom: '24px',
          borderTop: '4px solid var(--aiims-primary, #6366f1)',
        }}
      >
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '20px',
          }}
        >
          {/* Learner Meta */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div
              style={{
                width: '56px',
                height: '56px',
                borderRadius: '50%',
                backgroundColor: 'var(--aiims-sky-subtle, #e0f2fe)',
                color: 'var(--aiims-sky-text, #0369a1)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 800,
                fontSize: '22px',
                border: '2px solid #bae6fd',
              }}
            >
              {learner.name ? learner.name.charAt(0).toUpperCase() : 'L'}
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <h1
                  style={{
                    margin: 0,
                    fontSize: '22px',
                    fontWeight: 800,
                    color: 'var(--text-heading, #0f172a)',
                  }}
                >
                  {learner.name}
                </h1>
                <Badge variant="primary">{learner.track || 'Student'}</Badge>
              </div>
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '16px',
                  marginTop: '6px',
                  fontSize: '13px',
                  color: 'var(--text-secondary, #64748b)',
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <Mail size={14} /> {learner.email}
                </span>
                <span style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <GraduationCap size={14} /> {learner.college || 'Engineering College'}
                </span>
                <span style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <User size={14} /> ID: <code style={{ fontSize: '11px' }}>{learner.id}</code>
                </span>
              </div>
            </div>
          </div>

          {/* Learner Submission Statistics */}
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
            <div
              style={{
                padding: '10px 16px',
                borderRadius: '8px',
                backgroundColor: 'var(--aiims-bg-subtle, #f8fafc)',
                border: '1px solid var(--aiims-border-subtle, #e2e8f0)',
                textAlign: 'center',
                minWidth: '100px',
              }}
            >
              <div
                style={{
                  fontSize: '11px',
                  color: 'var(--text-secondary, #64748b)',
                  fontWeight: 600,
                }}
              >
                Total Submissions
              </div>
              <div
                style={{
                  fontSize: '20px',
                  fontWeight: 800,
                  color: 'var(--text-primary, #0f172a)',
                  marginTop: '2px',
                }}
              >
                {stats.totalSubmissions}
              </div>
            </div>

            <div
              style={{
                padding: '10px 16px',
                borderRadius: '8px',
                backgroundColor: '#fffbeb',
                border: '1px solid #fef3c7',
                textAlign: 'center',
                minWidth: '100px',
              }}
            >
              <div style={{ fontSize: '11px', color: '#b45309', fontWeight: 600 }}>
                Pending Reviews
              </div>
              <div
                style={{ fontSize: '20px', fontWeight: 800, color: '#b45309', marginTop: '2px' }}
              >
                {stats.pendingReviews}
              </div>
            </div>

            <div
              style={{
                padding: '10px 16px',
                borderRadius: '8px',
                backgroundColor: '#ecfdf5',
                border: '1px solid #a7f3d0',
                textAlign: 'center',
                minWidth: '100px',
              }}
            >
              <div style={{ fontSize: '11px', color: '#047857', fontWeight: 600 }}>
                Completed Reviews
              </div>
              <div
                style={{ fontSize: '20px', fontWeight: 800, color: '#047857', marginTop: '2px' }}
              >
                {stats.completedReviews}
              </div>
            </div>
          </div>
        </div>
      </Surface>

      {/* Main Module Tabs: CLARITY vs FOCUS */}
      <div
        style={{
          display: 'flex',
          gap: '8px',
          borderBottom: '2px solid var(--aiims-border-subtle, #e2e8f0)',
          marginBottom: '20px',
        }}
      >
        <button
          onClick={() => setActiveTab('CLARITY')}
          style={{
            padding: '12px 24px',
            background: 'none',
            border: 'none',
            borderBottom:
              activeTab === 'CLARITY'
                ? '3px solid var(--aiims-primary, #6366f1)'
                : '3px solid transparent',
            color:
              activeTab === 'CLARITY'
                ? 'var(--aiims-primary, #6366f1)'
                : 'var(--text-secondary, #64748b)',
            fontWeight: 800,
            fontSize: '15px',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            marginBottom: '-2px',
          }}
        >
          <Layers size={18} />
          CLARITY MODULE
          <span
            style={{
              padding: '2px 8px',
              borderRadius: '12px',
              fontSize: '12px',
              fontWeight: 700,
              backgroundColor: activeTab === 'CLARITY' ? '#e0e7ff' : '#f1f5f9',
              color: activeTab === 'CLARITY' ? '#4338ca' : '#64748b',
            }}
          >
            {stats.clarityStats.total}{' '}
            {stats.clarityStats.pending > 0 && `(${stats.clarityStats.pending} pending)`}
          </span>
        </button>

        <button
          onClick={() => setActiveTab('FOCUS')}
          style={{
            padding: '12px 24px',
            background: 'none',
            border: 'none',
            borderBottom:
              activeTab === 'FOCUS'
                ? '3px solid var(--aiims-primary, #6366f1)'
                : '3px solid transparent',
            color:
              activeTab === 'FOCUS'
                ? 'var(--aiims-primary, #6366f1)'
                : 'var(--text-secondary, #64748b)',
            fontWeight: 800,
            fontSize: '15px',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            marginBottom: '-2px',
          }}
        >
          <Award size={18} />
          FOCUS MODULE
          <span
            style={{
              padding: '2px 8px',
              borderRadius: '12px',
              fontSize: '12px',
              fontWeight: 700,
              backgroundColor: activeTab === 'FOCUS' ? '#e0e7ff' : '#f1f5f9',
              color: activeTab === 'FOCUS' ? '#4338ca' : '#64748b',
            }}
          >
            {stats.focusStats.total}{' '}
            {stats.focusStats.pending > 0 && `(${stats.focusStats.pending} pending)`}
          </span>
        </button>
      </div>

      {/* TAB CONTENT: CLARITY */}
      {activeTab === 'CLARITY' && (
        <div>
          {/* Difficulty Filter Bar */}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: '10px',
              marginBottom: '20px',
              padding: '12px 16px',
              backgroundColor: 'var(--aiims-bg-card, #ffffff)',
              borderRadius: '8px',
              border: '1px solid var(--aiims-border-subtle, #e2e8f0)',
            }}
          >
            <span
              style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-secondary, #64748b)' }}
            >
              Filter by Difficulty:
            </span>

            <button
              onClick={() => setClarityDifficultyFilter('all')}
              style={{
                padding: '6px 12px',
                borderRadius: '6px',
                border: '1px solid',
                borderColor:
                  clarityDifficultyFilter === 'all' ? 'var(--aiims-primary, #6366f1)' : '#e2e8f0',
                backgroundColor: clarityDifficultyFilter === 'all' ? '#e0e7ff' : '#f8fafc',
                color: clarityDifficultyFilter === 'all' ? '#4338ca' : '#475569',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              All ({stats.clarityStats.total})
            </button>

            <button
              onClick={() => setClarityDifficultyFilter('easy')}
              style={{
                padding: '6px 12px',
                borderRadius: '6px',
                border: '1px solid',
                borderColor: clarityDifficultyFilter === 'easy' ? '#10b981' : '#e2e8f0',
                backgroundColor: clarityDifficultyFilter === 'easy' ? '#ecfdf5' : '#f8fafc',
                color: clarityDifficultyFilter === 'easy' ? '#047857' : '#475569',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Easy ({stats.clarityStats.easy.total}){' '}
              {stats.clarityStats.easy.pending > 0 &&
                `· ${stats.clarityStats.easy.pending} pending`}
            </button>

            <button
              onClick={() => setClarityDifficultyFilter('medium')}
              style={{
                padding: '6px 12px',
                borderRadius: '6px',
                border: '1px solid',
                borderColor: clarityDifficultyFilter === 'medium' ? '#3b82f6' : '#e2e8f0',
                backgroundColor: clarityDifficultyFilter === 'medium' ? '#eff6ff' : '#f8fafc',
                color: clarityDifficultyFilter === 'medium' ? '#1d4ed8' : '#475569',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Medium ({stats.clarityStats.medium.total}){' '}
              {stats.clarityStats.medium.pending > 0 &&
                `· ${stats.clarityStats.medium.pending} pending`}
            </button>

            <button
              onClick={() => setClarityDifficultyFilter('hard')}
              style={{
                padding: '6px 12px',
                borderRadius: '6px',
                border: '1px solid',
                borderColor: clarityDifficultyFilter === 'hard' ? '#ef4444' : '#e2e8f0',
                backgroundColor: clarityDifficultyFilter === 'hard' ? '#fef2f2' : '#f8fafc',
                color: clarityDifficultyFilter === 'hard' ? '#b91c1c' : '#475569',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Hard ({stats.clarityStats.hard.total}){' '}
              {stats.clarityStats.hard.pending > 0 &&
                `· ${stats.clarityStats.hard.pending} pending`}
            </button>
          </div>

          {/* Clarity Questions List */}
          {filteredClarity.length === 0 ? (
            <Surface style={{ padding: '40px', textAlign: 'center' }}>
              <Layers size={36} style={{ color: '#94a3b8', marginBottom: '12px' }} />
              <div
                style={{ fontSize: '15px', fontWeight: 700, color: 'var(--text-heading, #0f172a)' }}
              >
                No Clarity submissions found for this filter.
              </div>
            </Surface>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {filteredClarity.map((sub, idx) => {
                const subId = String(sub.id || sub._id);
                const isExpanded = !!expandedCards[subId];
                const executionState = executionOutputs[subId];

                return (
                  <Surface
                    key={subId}
                    style={{
                      border: '1px solid var(--aiims-border-subtle, #e2e8f0)',
                      borderRadius: '10px',
                      overflow: 'hidden',
                      transition: 'box-shadow 0.2s ease',
                      boxShadow: isExpanded ? '0 4px 12px rgba(0,0,0,0.06)' : 'none',
                    }}
                  >
                    {/* Card Header */}
                    <div
                      onClick={() => toggleExpand(subId)}
                      style={{
                        padding: '16px 20px',
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        cursor: 'pointer',
                        backgroundColor: isExpanded
                          ? 'var(--aiims-bg-subtle, #f8fafc)'
                          : 'var(--aiims-bg-card, #ffffff)',
                        borderBottom: isExpanded
                          ? '1px solid var(--aiims-border-subtle, #e2e8f0)'
                          : 'none',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <button
                          style={{
                            background: 'none',
                            border: 'none',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            color: 'var(--text-secondary, #64748b)',
                          }}
                        >
                          {isExpanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                        </button>

                        <div>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              marginBottom: '4px',
                            }}
                          >
                            <span
                              style={{
                                fontSize: '12px',
                                fontWeight: 800,
                                color: 'var(--aiims-primary, #6366f1)',
                              }}
                            >
                              {sub.formattedSet ||
                                `Set ${String(sub.setNumber || idx + 1).padStart(2, '0')}`}{' '}
                              · {sub.formattedQuestionNumber || `Q${idx + 1}`}
                            </span>
                            {getDifficultyBadge(sub.difficulty)}
                            {getStatusBadge(sub.status)}
                            {typeof sub.score === 'number' && sub.score > 0 && (
                              <span style={{ fontSize: '12px', fontWeight: 700, color: '#059669' }}>
                                Score: {sub.score}% {sub.rewardAwarded && '· +10 AC'}
                              </span>
                            )}
                          </div>
                          <div
                            style={{
                              fontSize: '15px',
                              fontWeight: 700,
                              color: 'var(--text-heading, #0f172a)',
                            }}
                          >
                            {sub.taskTitle || sub.taskId}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span style={{ fontSize: '12px', color: 'var(--text-secondary, #64748b)' }}>
                          Submitted:{' '}
                          {sub.submittedAt
                            ? new Date(sub.submittedAt).toLocaleDateString()
                            : 'Recently'}
                        </span>

                        <Button
                          variant="primary"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            onReviewSubmission(subId);
                          }}
                          icon={<ExternalLink size={13} />}
                        >
                          Review Submission
                        </Button>
                      </div>
                    </div>

                    {/* Card Body (Expanded) */}
                    {isExpanded && (
                      <div style={{ padding: '20px' }}>
                        <div
                          style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
                            gap: '20px',
                            marginBottom: '20px',
                          }}
                        >
                          {/* A & B: Original Question & Requirements */}
                          <div
                            style={{
                              backgroundColor: 'var(--aiims-bg-subtle, #f8fafc)',
                              padding: '16px',
                              borderRadius: '8px',
                              border: '1px solid var(--aiims-border-subtle, #e2e8f0)',
                            }}
                          >
                            <div
                              style={{
                                fontSize: '12px',
                                fontWeight: 800,
                                color: 'var(--text-secondary, #64748b)',
                                textTransform: 'uppercase',
                                marginBottom: '8px',
                              }}
                            >
                              A. Original Question & Task Instructions
                            </div>
                            <div
                              style={{
                                fontSize: '14px',
                                fontWeight: 600,
                                color: 'var(--text-heading, #0f172a)',
                                marginBottom: '8px',
                                lineHeight: 1.5,
                              }}
                            >
                              {sub.questionText || sub.taskTitle || 'Prompt formulation challenge.'}
                            </div>
                            {sub.instructions && (
                              <div
                                style={{
                                  fontSize: '12px',
                                  color: 'var(--text-secondary, #64748b)',
                                  whiteSpace: 'pre-wrap',
                                  lineHeight: 1.5,
                                  maxHeight: '140px',
                                  overflowY: 'auto',
                                }}
                              >
                                {sub.instructions}
                              </div>
                            )}
                            {sub.expectedDeliverables && (
                              <div
                                style={{
                                  marginTop: '10px',
                                  paddingTop: '10px',
                                  borderTop: '1px dashed #cbd5e1',
                                  fontSize: '12px',
                                  color: '#0369a1',
                                }}
                              >
                                <strong>Expected Output:</strong> {sub.expectedDeliverables}
                              </div>
                            )}
                          </div>

                          {/* C: Learner's Submitted Prompt */}
                          <div
                            style={{
                              backgroundColor: '#f0fdf4',
                              padding: '16px',
                              borderRadius: '8px',
                              border: '1px solid #bbf7d0',
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                marginBottom: '8px',
                              }}
                            >
                              <span
                                style={{
                                  fontSize: '12px',
                                  fontWeight: 800,
                                  color: '#166534',
                                  textTransform: 'uppercase',
                                }}
                              >
                                C. Learner's Submitted Prompt
                              </span>
                              <div style={{ display: 'flex', gap: '6px' }}>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() =>
                                    handleCopyPrompt(subId, sub.userPrompt || sub.answerContent)
                                  }
                                  icon={
                                    copiedSubId === subId ? (
                                      <Check size={13} style={{ color: '#16a34a' }} />
                                    ) : (
                                      <Copy size={13} />
                                    )
                                  }
                                >
                                  {copiedSubId === subId ? 'Copied' : 'Copy Prompt'}
                                </Button>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleRunPrompt(sub)}
                                  disabled={executingSubId === subId}
                                  icon={
                                    executingSubId === subId ? (
                                      <RefreshCw size={13} className="aiims-spin" />
                                    ) : (
                                      <Play size={13} />
                                    )
                                  }
                                >
                                  {executingSubId === subId ? 'Running...' : 'Run Prompt'}
                                </Button>
                              </div>
                            </div>

                            <pre
                              style={{
                                margin: 0,
                                fontSize: '13px',
                                fontFamily: 'monospace',
                                color: '#14532d',
                                backgroundColor: '#ffffff',
                                padding: '12px',
                                borderRadius: '6px',
                                border: '1px solid #dcfce7',
                                maxHeight: '140px',
                                overflowY: 'auto',
                                whiteSpace: 'pre-wrap',
                                wordBreak: 'break-word',
                              }}
                            >
                              {sub.userPrompt ||
                                sub.answerContent ||
                                'No prompt content available.'}
                            </pre>
                          </div>
                        </div>

                        {/* D: Learner's Answer / Output */}
                        <div
                          style={{
                            backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                            padding: '16px',
                            borderRadius: '8px',
                            border: '1px solid var(--aiims-border-subtle, #e2e8f0)',
                            marginBottom: '16px',
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              marginBottom: '8px',
                            }}
                          >
                            <span
                              style={{
                                fontSize: '12px',
                                fontWeight: 800,
                                color: 'var(--text-secondary, #64748b)',
                                textTransform: 'uppercase',
                              }}
                            >
                              D. Learner's Submitted Answer / Artifact
                            </span>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setModalSubmission(sub)}
                              icon={<Eye size={13} />}
                            >
                              View Full Answer
                            </Button>
                          </div>
                          <div
                            style={{
                              fontSize: '13px',
                              lineHeight: 1.6,
                              color: 'var(--text-primary, #0f172a)',
                              maxHeight: '120px',
                              overflowY: 'auto',
                              whiteSpace: 'pre-wrap',
                              fontFamily: 'monospace',
                              backgroundColor: 'var(--aiims-bg-subtle, #f8fafc)',
                              padding: '10px 14px',
                              borderRadius: '6px',
                            }}
                          >
                            {sub.answerContent}
                          </div>
                        </div>

                        {/* Live Run Prompt Output Display */}
                        {executionState && (
                          <div
                            style={{
                              padding: '14px 16px',
                              borderRadius: '8px',
                              backgroundColor:
                                executionState.status === 'error' ? '#fef2f2' : '#f8fafc',
                              border:
                                executionState.status === 'error'
                                  ? '1px solid #fecaca'
                                  : '1px solid #e2e8f0',
                              marginBottom: '16px',
                            }}
                          >
                            <div
                              style={{
                                fontSize: '12px',
                                fontWeight: 800,
                                color: executionState.status === 'error' ? '#b91c1c' : '#334155',
                                marginBottom: '6px',
                              }}
                            >
                              {executionState.status === 'running' && 'AI Execution in Progress...'}
                              {executionState.status === 'success' &&
                                'AI Output Generated Successfully:'}
                              {executionState.status === 'error' && 'AI Execution Error:'}
                            </div>
                            {executionState.status === 'running' && (
                              <div
                                style={{
                                  fontSize: '13px',
                                  color: '#64748b',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '8px',
                                }}
                              >
                                <RefreshCw size={14} className="aiims-spin" /> Calling model to
                                execute submitted prompt...
                              </div>
                            )}
                            {executionState.status === 'success' && (
                              <pre
                                style={{
                                  margin: 0,
                                  fontSize: '12px',
                                  fontFamily: 'monospace',
                                  color: '#0f172a',
                                  whiteSpace: 'pre-wrap',
                                  maxHeight: '180px',
                                  overflowY: 'auto',
                                }}
                              >
                                {executionState.output}
                              </pre>
                            )}
                            {executionState.status === 'error' && (
                              <div style={{ fontSize: '13px', color: '#b91c1c' }}>
                                {executionState.error}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Action Footer */}
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                          <Button
                            variant="primary"
                            onClick={() => onReviewSubmission(subId)}
                            icon={<ExternalLink size={14} />}
                          >
                            Open 3-Panel Review Workspace
                          </Button>
                        </div>
                      </div>
                    )}
                  </Surface>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB CONTENT: FOCUS */}
      {activeTab === 'FOCUS' && (
        <div>
          {/* Section Filter Bar */}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: '10px',
              marginBottom: '20px',
              padding: '12px 16px',
              backgroundColor: 'var(--aiims-bg-card, #ffffff)',
              borderRadius: '8px',
              border: '1px solid var(--aiims-border-subtle, #e2e8f0)',
            }}
          >
            <span
              style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-secondary, #64748b)' }}
            >
              Filter by Section:
            </span>

            <button
              onClick={() => setFocusSectionFilter('all')}
              style={{
                padding: '6px 12px',
                borderRadius: '6px',
                border: '1px solid',
                borderColor:
                  focusSectionFilter === 'all' ? 'var(--aiims-primary, #6366f1)' : '#e2e8f0',
                backgroundColor: focusSectionFilter === 'all' ? '#e0e7ff' : '#f8fafc',
                color: focusSectionFilter === 'all' ? '#4338ca' : '#475569',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              All Sections ({stats.focusStats.total})
            </button>

            {availableFocusSections.map((sec) => {
              const secData = stats.focusStats.sections[sec];
              const isSelected = focusSectionFilter === sec;
              return (
                <button
                  key={sec}
                  onClick={() => setFocusSectionFilter(sec)}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '6px',
                    border: '1px solid',
                    borderColor: isSelected ? 'var(--aiims-primary, #6366f1)' : '#e2e8f0',
                    backgroundColor: isSelected ? '#e0e7ff' : '#f8fafc',
                    color: isSelected ? '#4338ca' : '#475569',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {sec} ({secData?.total || 0}){' '}
                  {secData?.pending > 0 && `· ${secData.pending} pending`}
                </button>
              );
            })}
          </div>

          {/* Focus Questions List */}
          {filteredFocus.length === 0 ? (
            <Surface style={{ padding: '40px', textAlign: 'center' }}>
              <Award size={36} style={{ color: '#94a3b8', marginBottom: '12px' }} />
              <div
                style={{ fontSize: '15px', fontWeight: 700, color: 'var(--text-heading, #0f172a)' }}
              >
                No Focus submissions found for this filter.
              </div>
            </Surface>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {filteredFocus.map((sub, idx) => {
                const subId = String(sub.id || sub._id);
                const isExpanded = !!expandedCards[subId];
                const executionState = executionOutputs[subId];

                return (
                  <Surface
                    key={subId}
                    style={{
                      border: '1px solid var(--aiims-border-subtle, #e2e8f0)',
                      borderRadius: '10px',
                      overflow: 'hidden',
                      transition: 'box-shadow 0.2s ease',
                      boxShadow: isExpanded ? '0 4px 12px rgba(0,0,0,0.06)' : 'none',
                    }}
                  >
                    {/* Card Header */}
                    <div
                      onClick={() => toggleExpand(subId)}
                      style={{
                        padding: '16px 20px',
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        cursor: 'pointer',
                        backgroundColor: isExpanded
                          ? 'var(--aiims-bg-subtle, #f8fafc)'
                          : 'var(--aiims-bg-card, #ffffff)',
                        borderBottom: isExpanded
                          ? '1px solid var(--aiims-border-subtle, #e2e8f0)'
                          : 'none',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <button
                          style={{
                            background: 'none',
                            border: 'none',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            color: 'var(--text-secondary, #64748b)',
                          }}
                        >
                          {isExpanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                        </button>

                        <div>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              marginBottom: '4px',
                            }}
                          >
                            <span style={{ fontSize: '12px', fontWeight: 800, color: '#0284c7' }}>
                              {sub.sectionName || 'Focus Challenge'} ·{' '}
                              {sub.formattedSet || `Set ${sub.setNumber || 1}`} ·{' '}
                              {sub.formattedQuestionNumber || `Q${idx + 1}`}
                            </span>
                            {getDifficultyBadge(sub.difficulty)}
                            {getStatusBadge(sub.status)}
                            {typeof sub.score === 'number' && sub.score > 0 && (
                              <span style={{ fontSize: '12px', fontWeight: 700, color: '#059669' }}>
                                Score: {sub.score}% {sub.rewardAwarded && '· +10 AC'}
                              </span>
                            )}
                          </div>
                          <div
                            style={{
                              fontSize: '15px',
                              fontWeight: 700,
                              color: 'var(--text-heading, #0f172a)',
                            }}
                          >
                            {sub.taskTitle || sub.taskId}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span style={{ fontSize: '12px', color: 'var(--text-secondary, #64748b)' }}>
                          Submitted:{' '}
                          {sub.submittedAt
                            ? new Date(sub.submittedAt).toLocaleDateString()
                            : 'Recently'}
                        </span>

                        <Button
                          variant="primary"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            onReviewSubmission(subId);
                          }}
                          icon={<ExternalLink size={13} />}
                        >
                          Review Submission
                        </Button>
                      </div>
                    </div>

                    {/* Card Body (Expanded) */}
                    {isExpanded && (
                      <div style={{ padding: '20px' }}>
                        <div
                          style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
                            gap: '20px',
                            marginBottom: '20px',
                          }}
                        >
                          {/* A & B: Original Question & Requirements */}
                          <div
                            style={{
                              backgroundColor: 'var(--aiims-bg-subtle, #f8fafc)',
                              padding: '16px',
                              borderRadius: '8px',
                              border: '1px solid var(--aiims-border-subtle, #e2e8f0)',
                            }}
                          >
                            <div
                              style={{
                                fontSize: '12px',
                                fontWeight: 800,
                                color: 'var(--text-secondary, #64748b)',
                                textTransform: 'uppercase',
                                marginBottom: '8px',
                              }}
                            >
                              A. Focus Scenario & Instructions
                            </div>
                            <div
                              style={{
                                fontSize: '14px',
                                fontWeight: 600,
                                color: 'var(--text-heading, #0f172a)',
                                marginBottom: '8px',
                                lineHeight: 1.5,
                              }}
                            >
                              {sub.questionText || sub.taskTitle || 'Focus engineering challenge.'}
                            </div>
                            {sub.instructions && (
                              <div
                                style={{
                                  fontSize: '12px',
                                  color: 'var(--text-secondary, #64748b)',
                                  whiteSpace: 'pre-wrap',
                                  lineHeight: 1.5,
                                  maxHeight: '140px',
                                  overflowY: 'auto',
                                }}
                              >
                                {sub.instructions}
                              </div>
                            )}
                            {sub.expectedDeliverables && (
                              <div
                                style={{
                                  marginTop: '10px',
                                  paddingTop: '10px',
                                  borderTop: '1px dashed #cbd5e1',
                                  fontSize: '12px',
                                  color: '#0369a1',
                                }}
                              >
                                <strong>Expected Deliverables:</strong> {sub.expectedDeliverables}
                              </div>
                            )}
                          </div>

                          {/* C: Learner's Submitted Prompt */}
                          <div
                            style={{
                              backgroundColor: '#f0fdf4',
                              padding: '16px',
                              borderRadius: '8px',
                              border: '1px solid #bbf7d0',
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                marginBottom: '8px',
                              }}
                            >
                              <span
                                style={{
                                  fontSize: '12px',
                                  fontWeight: 800,
                                  color: '#166534',
                                  textTransform: 'uppercase',
                                }}
                              >
                                C. Learner's Submitted Prompt
                              </span>
                              <div style={{ display: 'flex', gap: '6px' }}>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() =>
                                    handleCopyPrompt(subId, sub.userPrompt || sub.answerContent)
                                  }
                                  icon={
                                    copiedSubId === subId ? (
                                      <Check size={13} style={{ color: '#16a34a' }} />
                                    ) : (
                                      <Copy size={13} />
                                    )
                                  }
                                >
                                  {copiedSubId === subId ? 'Copied' : 'Copy Prompt'}
                                </Button>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleRunPrompt(sub)}
                                  disabled={executingSubId === subId}
                                  icon={
                                    executingSubId === subId ? (
                                      <RefreshCw size={13} className="aiims-spin" />
                                    ) : (
                                      <Play size={13} />
                                    )
                                  }
                                >
                                  {executingSubId === subId ? 'Running...' : 'Run Prompt'}
                                </Button>
                              </div>
                            </div>

                            <pre
                              style={{
                                margin: 0,
                                fontSize: '13px',
                                fontFamily: 'monospace',
                                color: '#14532d',
                                backgroundColor: '#ffffff',
                                padding: '12px',
                                borderRadius: '6px',
                                border: '1px solid #dcfce7',
                                maxHeight: '140px',
                                overflowY: 'auto',
                                whiteSpace: 'pre-wrap',
                                wordBreak: 'break-word',
                              }}
                            >
                              {sub.userPrompt ||
                                sub.answerContent ||
                                'No prompt content available.'}
                            </pre>
                          </div>
                        </div>

                        {/* D: Learner's Answer / Artifact */}
                        <div
                          style={{
                            backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                            padding: '16px',
                            borderRadius: '8px',
                            border: '1px solid var(--aiims-border-subtle, #e2e8f0)',
                            marginBottom: '16px',
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              marginBottom: '8px',
                            }}
                          >
                            <span
                              style={{
                                fontSize: '12px',
                                fontWeight: 800,
                                color: 'var(--text-secondary, #64748b)',
                                textTransform: 'uppercase',
                              }}
                            >
                              D. Learner's Submitted Answer / Script
                            </span>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setModalSubmission(sub)}
                              icon={<Eye size={13} />}
                            >
                              View Full Answer
                            </Button>
                          </div>
                          <div
                            style={{
                              fontSize: '13px',
                              lineHeight: 1.6,
                              color: 'var(--text-primary, #0f172a)',
                              maxHeight: '120px',
                              overflowY: 'auto',
                              whiteSpace: 'pre-wrap',
                              fontFamily: 'monospace',
                              backgroundColor: 'var(--aiims-bg-subtle, #f8fafc)',
                              padding: '10px 14px',
                              borderRadius: '6px',
                            }}
                          >
                            {sub.answerContent}
                          </div>
                        </div>

                        {/* Live Run Prompt Output Display */}
                        {executionState && (
                          <div
                            style={{
                              padding: '14px 16px',
                              borderRadius: '8px',
                              backgroundColor:
                                executionState.status === 'error' ? '#fef2f2' : '#f8fafc',
                              border:
                                executionState.status === 'error'
                                  ? '1px solid #fecaca'
                                  : '1px solid #e2e8f0',
                              marginBottom: '16px',
                            }}
                          >
                            <div
                              style={{
                                fontSize: '12px',
                                fontWeight: 800,
                                color: executionState.status === 'error' ? '#b91c1c' : '#334155',
                                marginBottom: '6px',
                              }}
                            >
                              {executionState.status === 'running' && 'AI Execution in Progress...'}
                              {executionState.status === 'success' &&
                                'AI Output Generated Successfully:'}
                              {executionState.status === 'error' && 'AI Execution Error:'}
                            </div>
                            {executionState.status === 'running' && (
                              <div
                                style={{
                                  fontSize: '13px',
                                  color: '#64748b',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '8px',
                                }}
                              >
                                <RefreshCw size={14} className="aiims-spin" /> Calling model to
                                execute submitted prompt...
                              </div>
                            )}
                            {executionState.status === 'success' && (
                              <pre
                                style={{
                                  margin: 0,
                                  fontSize: '12px',
                                  fontFamily: 'monospace',
                                  color: '#0f172a',
                                  whiteSpace: 'pre-wrap',
                                  maxHeight: '180px',
                                  overflowY: 'auto',
                                }}
                              >
                                {executionState.output}
                              </pre>
                            )}
                            {executionState.status === 'error' && (
                              <div style={{ fontSize: '13px', color: '#b91c1c' }}>
                                {executionState.error}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Action Footer */}
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                          <Button
                            variant="primary"
                            onClick={() => onReviewSubmission(subId)}
                            icon={<ExternalLink size={14} />}
                          >
                            Open 3-Panel Review Workspace
                          </Button>
                        </div>
                      </div>
                    )}
                  </Surface>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Full Answer Modal */}
      {modalSubmission && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0,0,0,0.5)',
            zIndex: 1000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
          }}
          onClick={() => setModalSubmission(null)}
        >
          <div
            style={{
              backgroundColor: 'var(--aiims-bg-card, #ffffff)',
              borderRadius: '12px',
              maxWidth: '800px',
              width: '100%',
              maxHeight: '85vh',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.2)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                padding: '16px 20px',
                borderBottom: '1px solid var(--aiims-border-subtle, #e2e8f0)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <div>
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>
                  {modalSubmission.taskTitle || modalSubmission.taskId}
                </h3>
                <span style={{ fontSize: '12px', color: 'var(--text-secondary, #64748b)' }}>
                  Learner Answer Viewer
                </span>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setModalSubmission(null)}>
                Close
              </Button>
            </div>
            <div style={{ padding: '20px', overflowY: 'auto', flex: 1 }}>
              <pre
                style={{
                  margin: 0,
                  fontSize: '13px',
                  fontFamily: 'monospace',
                  whiteSpace: 'pre-wrap',
                  lineHeight: 1.6,
                  color: 'var(--text-primary, #0f172a)',
                }}
              >
                {modalSubmission.answerContent}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
