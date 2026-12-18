import React, { useEffect, useState } from 'react';
import { Plus, X, CheckCircle2, AlertCircle, Trash2, Link2, RefreshCw } from 'lucide-react';
import { apiClient } from '../../api/client';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { ModalOverlay } from '../common/ModalOverlay';

export interface AdminLevelQuestionLinkRow {
  questionId: string;
  question: {
    questionId: string;
    title: string;
    topic: string;
    level: string;
    questionType?: string;
    status: string;
  };
}

export interface AdminCourseLevelRow {
  id: string;
  slug: string;
  title: string;
  difficulty: string;
  legacyTopic?: string | null;
  questionLinks: AdminLevelQuestionLinkRow[];
}

interface BankQuestionOption {
  questionId: string;
  title: string;
  topic: string;
  level: string;
  questionType?: string;
  status: string;
}

interface ClarityLevelQuestionModalProps {
  streamTitle: string;
  courseTitle: string;
  level: AdminCourseLevelRow;
  onClose: () => void;
  onChanged: () => Promise<void>;
}

const fieldStyle: React.CSSProperties = {
  padding: '8px 10px',
  borderRadius: '8px',
  border: '1px solid var(--border-color, #e2e8f0)',
  fontSize: '13px',
  backgroundColor: 'var(--surface-primary, #ffffff)',
  color: 'var(--text-primary, #0f172a)',
  width: '100%',
  boxSizing: 'border-box',
};

const OPTION_KEYS = ['A', 'B', 'C', 'D'] as const;

export const ClarityLevelQuestionModal: React.FC<ClarityLevelQuestionModalProps> = ({
  streamTitle,
  courseTitle,
  level,
  onClose,
  onChanged,
}) => {
  const [mode, setMode] = useState<'create' | 'existing'>('create');
  const [questionType, setQuestionType] = useState<'MCQ' | 'PROMPT'>('MCQ');
  const [topic, setTopic] = useState<string>(level.legacyTopic || streamTitle || 'Understanding');
  const [title, setTitle] = useState('');
  const [promptText, setPromptText] = useState('');
  const [hint, setHint] = useState('');
  const [status, setStatus] = useState<'DRAFT' | 'REVIEW' | 'APPROVED'>('DRAFT');

  // MCQ fields (Options A-D, Correct Answer, Explanation)
  const [mcqOptions, setMcqOptions] = useState<Record<(typeof OPTION_KEYS)[number], string>>({
    A: '',
    B: '',
    C: '',
    D: '',
  });
  const [correctOptionId, setCorrectOptionId] = useState<(typeof OPTION_KEYS)[number]>('A');
  const [explanation, setExplanation] = useState('');

  // PROMPT fields (Scenario, Expected Criteria, Rubric)
  const [testScenario, setTestScenario] = useState('');
  const [expectedCriteriaText, setExpectedCriteriaText] = useState('');
  const [rubricCriterion, setRubricCriterion] = useState('Clarity & Domain Accuracy');
  const [rubricMaxScore, setRubricMaxScore] = useState<number>(100);
  const [rubricDescription, setRubricDescription] = useState(
    'Addresses task requirements clearly and accurately.'
  );

  // Existing Question Bank picker state
  const [bankQuestions, setBankQuestions] = useState<BankQuestionOption[]>([]);
  const [loadingBank, setLoadingBank] = useState(false);
  const [selectedExistingId, setSelectedExistingId] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [unmappingId, setUnmappingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const linkedIds = new Set(level.questionLinks.map((q) => q.questionId));

  const loadExistingBank = async () => {
    setLoadingBank(true);
    setErrorMsg(null);
    try {
      const res = await apiClient.adminListClarityQuestions({ level: level.difficulty });
      const rows = Array.isArray(res?.questions) ? res.questions : [];
      setBankQuestions(rows);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to load existing Question Bank items.'
      );
    } finally {
      setLoadingBank(false);
    }
  };

  useEffect(() => {
    if (mode === 'existing') {
      void loadExistingBank();
    }
  }, [mode, level.difficulty]);

  const handleCreateAndMap = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (title.trim().length < 3) {
      setErrorMsg('Question title must be at least 3 characters.');
      return;
    }
    if (promptText.trim().length < 10) {
      setErrorMsg('Question text / prompt must be at least 10 characters.');
      return;
    }
    if (!topic.trim()) {
      setErrorMsg('Topic / domain tag is required.');
      return;
    }

    if (questionType === 'MCQ') {
      const emptyOpt = OPTION_KEYS.find((k) => !mcqOptions[k].trim());
      if (emptyOpt) {
        setErrorMsg(`Option ${emptyOpt} cannot be empty for an MCQ question.`);
        return;
      }
      if (explanation.trim().length < 3) {
        setErrorMsg('Please provide an answer explanation (at least 3 characters).');
        return;
      }
    } else {
      if (testScenario.trim().length < 10) {
        setErrorMsg('Test scenario must be at least 10 characters for a PROMPT question.');
        return;
      }
      const criteria = expectedCriteriaText
        .split(/\r?\n/)
        .map((c) => c.trim())
        .filter(Boolean);
      if (criteria.length === 0) {
        setErrorMsg('Enter at least 1 expected criterion (one per line).');
        return;
      }
      if (!rubricCriterion.trim() || !rubricDescription.trim() || rubricMaxScore <= 0) {
        setErrorMsg('Provide a valid scoring rubric criterion, description, and positive score.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const payload =
        questionType === 'MCQ'
          ? {
              topic: topic.trim(),
              level: level.difficulty,
              track: 'General',
              questionType: 'MCQ',
              title: title.trim(),
              promptText: promptText.trim(),
              hint: hint.trim() || undefined,
              options: OPTION_KEYS.map((id) => ({ id, label: mcqOptions[id].trim() })),
              correctOptionId,
              explanation: explanation.trim(),
              status,
              source: 'Human',
            }
          : {
              topic: topic.trim(),
              level: level.difficulty,
              track: 'General',
              questionType: 'PROMPT',
              title: title.trim(),
              promptText: promptText.trim(),
              hint: hint.trim() || undefined,
              testScenario: testScenario.trim(),
              expectedCriteria: expectedCriteriaText
                .split(/\r?\n/)
                .map((c) => c.trim())
                .filter(Boolean),
              scoringRubric: [
                {
                  criterion: rubricCriterion.trim(),
                  maxScore: Number(rubricMaxScore) || 100,
                  description: rubricDescription.trim(),
                },
              ],
              status,
              source: 'Human',
            };

      const createRes = await apiClient.adminCreateClarityQuestion(payload);
      if (!createRes?.success || !createRes?.question?.questionId) {
        setErrorMsg(createRes?.error || 'Failed to create question.');
        return;
      }

      const createdId = createRes.question.questionId as string;
      const mapRes = await apiClient.adminMapLevelQuestions(level.id, [createdId]);
      if (!mapRes?.success) {
        setErrorMsg(
          mapRes?.error ||
            `Question "${createdId}" was created, but level mapping failed. You can link it from "Link Existing Question".`
        );
        return;
      }

      setSuccessMsg(
        `Saved and linked "${title.trim()}" (${questionType} · ${level.difficulty} · ${status}) to ${level.title}.`
      );
      setTitle('');
      setPromptText('');
      setHint('');
      setMcqOptions({ A: '', B: '', C: '', D: '' });
      setCorrectOptionId('A');
      setExplanation('');
      setTestScenario('');
      setExpectedCriteriaText('');
      await onChanged();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save question.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleMapExisting = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!selectedExistingId) {
      setErrorMsg('Select a question to map to this level.');
      return;
    }
    if (linkedIds.has(selectedExistingId)) {
      setErrorMsg(`Question "${selectedExistingId}" is already mapped to ${level.title}.`);
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiClient.adminMapLevelQuestions(level.id, [selectedExistingId]);
      if (res?.success) {
        setSuccessMsg(`Linked "${selectedExistingId}" to ${level.title}.`);
        setSelectedExistingId('');
        await onChanged();
      } else {
        setErrorMsg(res?.error || 'Failed to map question to level.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to map question.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUnmap = async (questionId: string) => {
    setUnmappingId(questionId);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiClient.adminUnmapLevelQuestion(level.id, questionId);
      if (res?.success) {
        setSuccessMsg(`Unmapped "${questionId}" from ${level.title}.`);
        await onChanged();
      } else {
        setErrorMsg(res?.error || 'Failed to unmap question.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to unmap question.');
    } finally {
      setUnmappingId(null);
    }
  };

  const availableExisting = bankQuestions.filter((q) => !linkedIds.has(q.questionId));

  return (
    <ModalOverlay
      onClose={onClose}
      label={`${level.title} (${level.difficulty}) Questions`}
      closeOnBackdrop={false}
      busy={submitting}
    >
      <div
        style={{
          backgroundColor: 'var(--surface-primary, #ffffff)',
          borderRadius: '14px',
          border: '1px solid var(--border-color, #e2e8f0)',
          width: '100%',
          maxWidth: '760px',
          maxHeight: '90vh',
          overflowY: 'auto',
          padding: '22px',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
          color: 'var(--text-primary, #0f172a)',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: '12px',
          }}
        >
          <div>
            <div
              style={{
                fontSize: '12px',
                fontWeight: 700,
                color: 'var(--aiims-token-sky-accent, #2563eb)',
              }}
            >
              {streamTitle} · {courseTitle}
            </div>
            <h3 style={{ margin: '2px 0 4px', fontSize: '18px', fontWeight: 800 }}>
              {level.title} / {level.difficulty} — Manage Questions
            </h3>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary, #64748b)' }}>
              Scoped strictly to difficulty <strong>{level.difficulty}</strong>. Questions remain{' '}
              <code>DRAFT</code> unless explicitly approved.
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close level question editor"
            style={{
              border: 'none',
              background: 'none',
              cursor: 'pointer',
              color: 'var(--text-secondary, #64748b)',
              padding: '4px',
            }}
          >
            <X size={18} />
          </button>
        </div>

        {errorMsg && (
          <div
            role="alert"
            style={{
              padding: '10px 12px',
              borderRadius: '8px',
              backgroundColor: 'rgba(220, 38, 38, 0.08)',
              border: '1px solid rgba(220, 38, 38, 0.35)',
              color: 'var(--aiims-token-coral-accent, #dc2626)',
              fontSize: '12.5px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <AlertCircle size={15} />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div
            role="status"
            style={{
              padding: '10px 12px',
              borderRadius: '8px',
              backgroundColor: 'rgba(22, 163, 74, 0.08)',
              border: '1px solid rgba(22, 163, 74, 0.35)',
              color: 'var(--aiims-card-mint-text, #15803d)',
              fontSize: '12.5px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <CheckCircle2 size={15} />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Saved Questions Under This Level */}
        <div
          style={{
            padding: '12px',
            borderRadius: '10px',
            border: '1px solid var(--border-color, #e2e8f0)',
            backgroundColor: 'var(--surface-secondary, #f8fafc)',
          }}
        >
          <div
            style={{
              fontSize: '12.5px',
              fontWeight: 700,
              marginBottom: '8px',
              display: 'flex',
              justifyContent: 'space-between',
            }}
          >
            <span>Mapped Questions ({level.questionLinks.length})</span>
            <span>Difficulty: {level.difficulty}</span>
          </div>

          {level.questionLinks.length === 0 ? (
            <div style={{ fontSize: '12px', color: 'var(--text-secondary, #64748b)' }}>
              No questions mapped to {level.title} yet. Create a new question or link an existing{' '}
              {level.difficulty} question below.
            </div>
          ) : (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
                maxHeight: '170px',
                overflowY: 'auto',
              }}
            >
              {level.questionLinks.map((link) => (
                <div
                  key={link.questionId}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '6px 10px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--surface-primary, #ffffff)',
                    border: '1px solid var(--border-color, #e2e8f0)',
                    fontSize: '12px',
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 700 }}>{link.question.title}</div>
                    <div style={{ fontSize: '11px', color: 'var(--text-secondary, #64748b)' }}>
                      {link.questionId} · {link.question.topic}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Badge variant="neutral" size="sm">
                      {link.question.questionType || 'PROMPT'}
                    </Badge>
                    <Badge
                      variant={
                        link.question.status === 'APPROVED' || link.question.status === 'ACTIVE'
                          ? 'success'
                          : 'warning'
                      }
                      size="sm"
                    >
                      {link.question.status}
                    </Badge>
                    <button
                      aria-label={`Unmap ${link.questionId} from ${level.title}`}
                      type="button"
                      disabled={unmappingId === link.questionId}
                      onClick={() => void handleUnmap(link.questionId)}
                      title={`Unmap ${link.questionId} from ${level.title}`}
                      style={{
                        border: 'none',
                        background: 'none',
                        cursor: 'pointer',
                        color: 'var(--aiims-token-coral-accent, #dc2626)',
                        padding: '2px',
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Mode Switcher */}
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <Button
            type="button"
            size="sm"
            variant={mode === 'create' ? 'primary' : 'outline'}
            icon={<Plus size={14} />}
            onClick={() => {
              setMode('create');
              setErrorMsg(null);
            }}
          >
            Create & Add Question
          </Button>
          <Button
            type="button"
            size="sm"
            variant={mode === 'existing' ? 'primary' : 'outline'}
            icon={<Link2 size={14} />}
            onClick={() => {
              setMode('existing');
              setErrorMsg(null);
            }}
          >
            Link Existing {level.difficulty} Question
          </Button>
        </div>

        {mode === 'create' ? (
          <form
            onSubmit={handleCreateAndMap}
            style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}
          >
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
                gap: '10px',
              }}
            >
              <label style={{ fontSize: '12px', fontWeight: 700 }}>
                Question Type
                <select
                  value={questionType}
                  onChange={(e) => setQuestionType(e.target.value as 'MCQ' | 'PROMPT')}
                  style={{ ...fieldStyle, marginTop: '4px' }}
                >
                  <option value="MCQ">MCQ (Options A–D)</option>
                  <option value="PROMPT">PROMPT (Rubric Challenge)</option>
                </select>
              </label>

              <label style={{ fontSize: '12px', fontWeight: 700 }}>
                Difficulty (Locked to Level)
                <input
                  readOnly
                  value={`${level.title} (${level.difficulty})`}
                  style={{ ...fieldStyle, marginTop: '4px', opacity: 0.8 }}
                />
              </label>

              <label style={{ fontSize: '12px', fontWeight: 700 }}>
                Topic / Domain Tag
                <input
                  required
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  style={{ ...fieldStyle, marginTop: '4px' }}
                />
              </label>

              <label style={{ fontSize: '12px', fontWeight: 700 }}>
                Approval Status
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as 'DRAFT' | 'REVIEW' | 'APPROVED')}
                  style={{ ...fieldStyle, marginTop: '4px' }}
                >
                  <option value="DRAFT">DRAFT (Review later)</option>
                  <option value="REVIEW">REVIEW</option>
                  <option value="APPROVED">APPROVED (Visible when stream published)</option>
                </select>
              </label>
            </div>

            <label style={{ fontSize: '12px', fontWeight: 700 }}>
              Question Title
              <input
                required
                placeholder="e.g., Prompt Injection Trust Boundary Isolation"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                style={{ ...fieldStyle, marginTop: '4px' }}
              />
            </label>

            <label style={{ fontSize: '12px', fontWeight: 700 }}>
              {questionType === 'MCQ' ? 'Question Text' : 'Prompt Instructions'}
              <textarea
                required
                rows={3}
                placeholder={
                  questionType === 'MCQ'
                    ? 'Enter the complete multiple-choice question...'
                    : 'Enter the prompt engineering task instructions...'
                }
                value={promptText}
                onChange={(e) => setPromptText(e.target.value)}
                style={{ ...fieldStyle, marginTop: '4px' }}
              />
            </label>

            {questionType === 'MCQ' ? (
              <>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                    gap: '10px',
                  }}
                >
                  {OPTION_KEYS.map((key) => (
                    <label key={key} style={{ fontSize: '12px', fontWeight: 700 }}>
                      Option {key}
                      <input
                        required
                        placeholder={`Answer choice ${key}`}
                        value={mcqOptions[key]}
                        onChange={(e) =>
                          setMcqOptions((prev) => ({ ...prev, [key]: e.target.value }))
                        }
                        style={{ ...fieldStyle, marginTop: '4px' }}
                      />
                    </label>
                  ))}
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '180px 1fr',
                    gap: '10px',
                  }}
                >
                  <label style={{ fontSize: '12px', fontWeight: 700 }}>
                    Correct Answer
                    <select
                      value={correctOptionId}
                      onChange={(e) =>
                        setCorrectOptionId(e.target.value as (typeof OPTION_KEYS)[number])
                      }
                      style={{ ...fieldStyle, marginTop: '4px' }}
                    >
                      {OPTION_KEYS.map((key) => (
                        <option key={key} value={key}>
                          Option {key}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label style={{ fontSize: '12px', fontWeight: 700 }}>
                    Hint (optional)
                    <input
                      placeholder="Optional clue shown to learner"
                      value={hint}
                      onChange={(e) => setHint(e.target.value)}
                      style={{ ...fieldStyle, marginTop: '4px' }}
                    />
                  </label>
                </div>

                <label style={{ fontSize: '12px', fontWeight: 700 }}>
                  Answer Explanation
                  <textarea
                    required
                    rows={2}
                    placeholder="Explain why the correct option is accurate and why distractors fail..."
                    value={explanation}
                    onChange={(e) => setExplanation(e.target.value)}
                    style={{ ...fieldStyle, marginTop: '4px' }}
                  />
                </label>
              </>
            ) : (
              <>
                <label style={{ fontSize: '12px', fontWeight: 700 }}>
                  Test Scenario / Context
                  <textarea
                    required
                    rows={2}
                    placeholder="Provide the realistic input scenario or dataset..."
                    value={testScenario}
                    onChange={(e) => setTestScenario(e.target.value)}
                    style={{ ...fieldStyle, marginTop: '4px' }}
                  />
                </label>

                <label style={{ fontSize: '12px', fontWeight: 700 }}>
                  Expected Criteria (one per line)
                  <textarea
                    required
                    rows={3}
                    placeholder={'Defines clear trust boundary\nRejects untrusted instructions'}
                    value={expectedCriteriaText}
                    onChange={(e) => setExpectedCriteriaText(e.target.value)}
                    style={{ ...fieldStyle, marginTop: '4px' }}
                  />
                </label>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 110px 1fr',
                    gap: '10px',
                  }}
                >
                  <label style={{ fontSize: '12px', fontWeight: 700 }}>
                    Rubric Criterion
                    <input
                      required
                      value={rubricCriterion}
                      onChange={(e) => setRubricCriterion(e.target.value)}
                      style={{ ...fieldStyle, marginTop: '4px' }}
                    />
                  </label>
                  <label style={{ fontSize: '12px', fontWeight: 700 }}>
                    Max Score
                    <input
                      required
                      type="number"
                      min={1}
                      max={100}
                      value={rubricMaxScore}
                      onChange={(e) => setRubricMaxScore(Number(e.target.value) || 100)}
                      style={{ ...fieldStyle, marginTop: '4px' }}
                    />
                  </label>
                  <label style={{ fontSize: '12px', fontWeight: 700 }}>
                    Hint (optional)
                    <input
                      placeholder="Optional clue"
                      value={hint}
                      onChange={(e) => setHint(e.target.value)}
                      style={{ ...fieldStyle, marginTop: '4px' }}
                    />
                  </label>
                </div>
                <label style={{ fontSize: '12px', fontWeight: 700 }}>
                  Rubric Description
                  <input
                    required
                    value={rubricDescription}
                    onChange={(e) => setRubricDescription(e.target.value)}
                    style={{ ...fieldStyle, marginTop: '4px' }}
                  />
                </label>
              </>
            )}

            <div
              style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}
            >
              <Button type="button" variant="outline" size="sm" onClick={onClose}>
                Close
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={submitting}>
                {submitting ? 'Saving...' : `Save to ${level.title}`}
              </Button>
            </div>
          </form>
        ) : (
          <form
            onSubmit={handleMapExisting}
            style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '12.5px', fontWeight: 700 }}>
                Available {level.difficulty} Questions in Bank ({availableExisting.length})
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                icon={<RefreshCw size={13} />}
                onClick={() => void loadExistingBank()}
                disabled={loadingBank}
              >
                Refresh
              </Button>
            </div>

            {loadingBank ? (
              <div style={{ fontSize: '12.5px', color: 'var(--text-secondary, #64748b)' }}>
                Loading Question Bank ({level.difficulty})...
              </div>
            ) : availableExisting.length === 0 ? (
              <div style={{ fontSize: '12.5px', color: 'var(--text-secondary, #64748b)' }}>
                No unmapped {level.difficulty} questions available in Question Bank. Switch to
                &ldquo;Create &amp; Add Question&rdquo; to create one.
              </div>
            ) : (
              <select
                aria-label="Existing question"
                value={selectedExistingId}
                onChange={(e) => setSelectedExistingId(e.target.value)}
                style={fieldStyle}
              >
                <option value="">-- Select {level.difficulty} Question --</option>
                {availableExisting.map((q) => (
                  <option key={q.questionId} value={q.questionId}>
                    [{q.questionType || 'PROMPT'} · {q.status}] {q.title} ({q.questionId})
                  </option>
                ))}
              </select>
            )}

            <div
              style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}
            >
              <Button type="button" variant="outline" size="sm" onClick={onClose}>
                Close
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={submitting || !selectedExistingId}
              >
                {submitting ? 'Mapping...' : `Link Question to ${level.title}`}
              </Button>
            </div>
          </form>
        )}
      </div>
    </ModalOverlay>
  );
};
