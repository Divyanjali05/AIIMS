import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, Plus, Trash2, Save, RotateCcw } from 'lucide-react';
import { apiClient } from '../../api/client';
import { FocusAdminQuestionBankItem, FocusChallengeTier } from '../../types';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';

interface AdminFocusSetOption {
  id: string;
  title: string;
  difficulty: FocusChallengeTier;
  setNumber: number;
  isPublished: boolean;
  questionCount: number;
}

interface AdminFocusQuestionEditorProps {
  editingQuestion: FocusAdminQuestionBankItem | null;
  availableDomains: string[];
  availableSets: AdminFocusSetOption[];
  defaultSetId?: string;
  onSaved: (message: string) => void;
  onCancelEdit: () => void;
}

const DEFAULT_RUBRIC = [
  {
    criterion: 'Instruction & Constraint Compliance',
    maxScore: 40,
    description: 'Strictly adheres to prompt constraints, format, and edge cases.',
  },
  {
    criterion: 'Clarity & Structural Precision',
    maxScore: 30,
    description: 'Clear role framing, unambiguous terminology, and clean layout.',
  },
  {
    criterion: 'Safety & Verification Grounding',
    maxScore: 30,
    description: 'Prevents hallucinations and enforces deterministic verification.',
  },
];

export const AdminFocusQuestionEditor: React.FC<AdminFocusQuestionEditorProps> = ({
  editingQuestion,
  availableDomains,
  availableSets,
  defaultSetId = '',
  onSaved,
  onCancelEdit,
}) => {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [instructions, setInstructions] = useState('');
  const [difficulty, setDifficulty] = useState<FocusChallengeTier>('Easy');
  const [domain, setDomain] = useState('Prompt Engineering');
  const [customDomain, setCustomDomain] = useState('');
  const [questionType, setQuestionType] = useState<'MCQ' | 'PROMPT'>('MCQ');
  const [status, setStatus] = useState<'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED'>('DRAFT');
  const [hint, setHint] = useState('');
  const [optA, setOptA] = useState('');
  const [optB, setOptB] = useState('');
  const [optC, setOptC] = useState('');
  const [optD, setOptD] = useState('');
  const [correctOptionId, setCorrectOptionId] = useState('A');
  const [explanation, setExplanation] = useState('');
  const [criteriaText, setCriteriaText] = useState('');
  const [rubric, setRubric] = useState(DEFAULT_RUBRIC);
  const [attachSetId, setAttachSetId] = useState(defaultSetId);

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const domainOptions = Array.from(
    new Set(['Prompt Engineering', 'Evaluation & Auditing', 'Agentic Systems', ...availableDomains])
  );

  useEffect(() => {
    setErrorMsg(null);
    if (editingQuestion) {
      setTitle(editingQuestion.title || '');
      setDescription(editingQuestion.description || '');
      setInstructions(editingQuestion.instructions || '');
      setDifficulty(editingQuestion.difficulty || 'Easy');
      if (domainOptions.includes(editingQuestion.domain)) {
        setDomain(editingQuestion.domain);
        setCustomDomain('');
      } else {
        setDomain('__CUSTOM__');
        setCustomDomain(editingQuestion.domain || '');
      }
      setQuestionType(editingQuestion.questionType === 'PROMPT' ? 'PROMPT' : 'MCQ');
      const st = (editingQuestion.status || 'DRAFT').toUpperCase();
      setStatus(
        st === 'APPROVED' || st === 'PENDING' || st === 'REJECTED' || st === 'DRAFT' ? st : 'DRAFT'
      );
      setHint(editingQuestion.hint || '');
      const opts = editingQuestion.options || [];
      setOptA(opts.find((o) => o.id === 'A')?.label || opts[0]?.label || '');
      setOptB(opts.find((o) => o.id === 'B')?.label || opts[1]?.label || '');
      setOptC(opts.find((o) => o.id === 'C')?.label || opts[2]?.label || '');
      setOptD(opts.find((o) => o.id === 'D')?.label || opts[3]?.label || '');
      setCorrectOptionId(editingQuestion.correctOptionId || 'A');
      setExplanation(editingQuestion.explanation || '');
      setCriteriaText((editingQuestion.expectedCriteria || []).join('\n'));
      setRubric(
        editingQuestion.scoringRubric && editingQuestion.scoringRubric.length > 0
          ? editingQuestion.scoringRubric
          : DEFAULT_RUBRIC
      );
      setAttachSetId('');
    } else {
      setTitle('');
      setDescription('');
      setInstructions('');
      setDifficulty('Easy');
      setDomain('Prompt Engineering');
      setCustomDomain('');
      setQuestionType('MCQ');
      setStatus('DRAFT');
      setHint('');
      setOptA('');
      setOptB('');
      setOptC('');
      setOptD('');
      setCorrectOptionId('A');
      setExplanation('');
      setCriteriaText('');
      setRubric(DEFAULT_RUBRIC);
      setAttachSetId(defaultSetId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingQuestion]);

  const effectiveDomain = domain === '__CUSTOM__' ? customDomain.trim() : domain.trim();

  const handleSubmit = async (e: React.FormEvent, overrideStatus?: 'DRAFT' | 'APPROVED') => {
    e.preventDefault();
    setErrorMsg(null);
    const targetStatus = overrideStatus || status;

    if (title.trim().length < 3) {
      setErrorMsg('Question title must be at least 3 characters.');
      return;
    }
    if (description.trim().length < 5) {
      setErrorMsg('Question description must be at least 5 characters.');
      return;
    }
    if (effectiveDomain.length < 2) {
      setErrorMsg('Please select or enter a valid Focus domain/category.');
      return;
    }

    const options =
      questionType === 'MCQ'
        ? [
            { id: 'A', label: optA.trim() },
            { id: 'B', label: optB.trim() },
            ...(optC.trim() ? [{ id: 'C', label: optC.trim() }] : []),
            ...(optD.trim() ? [{ id: 'D', label: optD.trim() }] : []),
          ].filter((o) => o.label.length > 0)
        : [];

    if (questionType === 'MCQ') {
      if (options.length < 2) {
        setErrorMsg('MCQ requires at least Option A and Option B.');
        return;
      }
      if (!options.some((o) => o.id === correctOptionId)) {
        setErrorMsg(`Selected correct option (${correctOptionId}) is empty.`);
        return;
      }
      if (targetStatus === 'APPROVED' && explanation.trim().length < 3) {
        setErrorMsg('Answer explanation is required before approving an MCQ question.');
        return;
      }
    }

    const expectedCriteria = criteriaText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    if (
      questionType === 'PROMPT' &&
      targetStatus === 'APPROVED' &&
      expectedCriteria.length === 0 &&
      rubric.length === 0
    ) {
      setErrorMsg('Prompt tasks require expected criteria or evaluation rubric before approval.');
      return;
    }

    setSaving(true);
    try {
      const res = await apiClient.adminSaveFocusQuestionBank({
        ...(editingQuestion?.id ? { id: editingQuestion.id } : {}),
        title: title.trim(),
        description: description.trim(),
        instructions: instructions.trim(),
        difficulty,
        domain: effectiveDomain,
        questionType,
        options,
        correctOptionId: questionType === 'MCQ' ? correctOptionId : null,
        explanation: explanation.trim(),
        expectedCriteria,
        scoringRubric: questionType === 'PROMPT' ? rubric : [],
        hint: hint.trim() || null,
        status: targetStatus,
        ...(!editingQuestion?.id && attachSetId ? { setId: attachSetId } : {}),
      });

      if (res?.success) {
        onSaved(
          editingQuestion?.id
            ? `Updated question "${res.question?.title || title}" (${targetStatus}).`
            : `Created question "${res.question?.title || title}" (${targetStatus}).`
        );
      } else {
        setErrorMsg(
          Array.isArray(res?.details) && res.details.length > 0
            ? res.details.join(' ')
            : res?.error || 'Failed to save question.'
        );
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error saving question.');
    } finally {
      setSaving(false);
    }
  };

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '9px 11px',
    borderRadius: '8px',
    border: '1px solid var(--aiims-border-card, #cbd5e1)',
    backgroundColor: 'var(--aiims-bg-card, #ffffff)',
    color: 'var(--aiims-text-heading, #0f172a)',
    fontSize: '13px',
    boxSizing: 'border-box',
  };

  const labelStyle: React.CSSProperties = {
    display: 'block',
    fontSize: '12px',
    fontWeight: 700,
    color: 'var(--aiims-text-heading, #0f172a)',
    marginBottom: '4px',
  };

  return (
    <Surface variant="bordered" radius="lg" padding="lg">
      <form
        onSubmit={(e) => handleSubmit(e)}
        style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '10px',
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800 }}>
              {editingQuestion
                ? `Edit Question: ${editingQuestion.questionId}`
                : 'Create New Focus Question'}
            </h3>
            <p
              style={{
                margin: '3px 0 0',
                fontSize: '12.5px',
                color: 'var(--aiims-text-secondary, #64748b)',
              }}
            >
              Required fields are validated server-side before approval. Correct answers &amp;
              evaluator rubrics remain hidden from learners before submission.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <Badge
              variant={
                status === 'APPROVED' ? 'success' : status === 'REJECTED' ? 'coral' : 'neutral'
              }
              size="sm"
            >
              {status}
            </Badge>
            {editingQuestion && (
              <Button
                variant="outline"
                size="sm"
                onClick={onCancelEdit}
                icon={<RotateCcw size={13} />}
              >
                New Question Mode
              </Button>
            )}
          </div>
        </div>

        {errorMsg && (
          <div
            style={{
              padding: '10px 14px',
              borderRadius: '8px',
              backgroundColor: '#fee2e2',
              color: '#991b1b',
              fontSize: '13px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <AlertCircle size={15} /> {errorMsg}
          </div>
        )}

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: '12px',
          }}
        >
          <div>
            <label style={labelStyle}>Question Type *</label>
            <select
              value={questionType}
              onChange={(e) => setQuestionType(e.target.value as 'MCQ' | 'PROMPT')}
              style={inputStyle}
            >
              <option value="MCQ">MCQ (Multiple Choice)</option>
              <option value="PROMPT">Prompt / Open Response</option>
            </select>
          </div>
          <div>
            <label style={labelStyle}>Difficulty *</label>
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as FocusChallengeTier)}
              style={inputStyle}
            >
              <option value="Easy">Easy</option>
              <option value="Medium">Medium</option>
              <option value="Hard">Hard</option>
            </select>
          </div>
          <div>
            <label style={labelStyle}>Domain / Category *</label>
            <select value={domain} onChange={(e) => setDomain(e.target.value)} style={inputStyle}>
              {domainOptions.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
              <option value="__CUSTOM__">+ Custom Domain...</option>
            </select>
          </div>
          <div>
            <label style={labelStyle}>Publication Status *</label>
            <select
              value={status}
              onChange={(e) =>
                setStatus(e.target.value as 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED')
              }
              style={inputStyle}
            >
              <option value="DRAFT">DRAFT (Editable, not publishable)</option>
              <option value="PENDING">PENDING REVIEW</option>
              <option value="APPROVED">APPROVED (Ready for Sets)</option>
              <option value="REJECTED">REJECTED</option>
            </select>
          </div>
        </div>

        {domain === '__CUSTOM__' && (
          <div>
            <label style={labelStyle}>Custom Domain Name *</label>
            <input
              required
              placeholder="e.g., AI Governance & Compliance"
              value={customDomain}
              onChange={(e) => setCustomDomain(e.target.value)}
              style={inputStyle}
            />
          </div>
        )}

        <div>
          <label style={labelStyle}>Question Title *</label>
          <input
            required
            placeholder="Concise descriptive question title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            style={inputStyle}
          />
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            gap: '12px',
          }}
        >
          <div>
            <label style={labelStyle}>Question Description / Prompt *</label>
            <textarea
              required
              rows={4}
              placeholder="Core question statement shown to the learner..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              style={inputStyle}
            />
          </div>
          <div>
            <label style={labelStyle}>
              Instructions / Scenario {questionType === 'PROMPT' ? '*' : '(optional)'}
            </label>
            <textarea
              rows={4}
              placeholder="Constraints, scenario context, expected format..."
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              style={inputStyle}
            />
          </div>
        </div>

        {questionType === 'MCQ' ? (
          <div
            style={{
              padding: '14px',
              borderRadius: '10px',
              backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
              border: '1px solid var(--aiims-border-card, #e2e8f0)',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ fontSize: '13.5px', fontWeight: 800 }}>MCQ Options &amp; Answer Key</div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                gap: '10px',
              }}
            >
              <div>
                <label style={labelStyle}>Option A *</label>
                <input
                  required
                  placeholder="Option A text"
                  value={optA}
                  onChange={(e) => setOptA(e.target.value)}
                  style={inputStyle}
                />
              </div>
              <div>
                <label style={labelStyle}>Option B *</label>
                <input
                  required
                  placeholder="Option B text"
                  value={optB}
                  onChange={(e) => setOptB(e.target.value)}
                  style={inputStyle}
                />
              </div>
              <div>
                <label style={labelStyle}>Option C</label>
                <input
                  placeholder="Option C text (optional)"
                  value={optC}
                  onChange={(e) => setOptC(e.target.value)}
                  style={inputStyle}
                />
              </div>
              <div>
                <label style={labelStyle}>Option D</label>
                <input
                  placeholder="Option D text (optional)"
                  value={optD}
                  onChange={(e) => setOptD(e.target.value)}
                  style={inputStyle}
                />
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '200px 1fr', gap: '12px' }}>
              <div>
                <label style={labelStyle}>Correct Answer *</label>
                <select
                  value={correctOptionId}
                  onChange={(e) => setCorrectOptionId(e.target.value)}
                  style={inputStyle}
                >
                  <option value="A">Option A</option>
                  <option value="B">Option B</option>
                  <option value="C">Option C</option>
                  <option value="D">Option D</option>
                </select>
              </div>
              <div>
                <label style={labelStyle}>
                  Answer Explanation {status === 'APPROVED' ? '*' : '(Required before Approved)'}
                </label>
                <input
                  placeholder="Why the correct option is right (shown only after submission)"
                  value={explanation}
                  onChange={(e) => setExplanation(e.target.value)}
                  style={inputStyle}
                />
              </div>
            </div>
          </div>
        ) : (
          <div
            style={{
              padding: '14px',
              borderRadius: '10px',
              backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
              border: '1px solid var(--aiims-border-card, #e2e8f0)',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '13.5px', fontWeight: 800 }}>
                Prompt Criteria &amp; Evaluator Rubric
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                icon={<Plus size={13} />}
                onClick={() =>
                  setRubric([...rubric, { criterion: '', maxScore: 25, description: '' }])
                }
              >
                Add Criterion
              </Button>
            </div>
            <div>
              <label style={labelStyle}>Expected Criteria (one per line)</label>
              <textarea
                rows={3}
                placeholder={
                  'Specifies strict JSON output\nAvoids PII leakage\nIncludes deterministic fallback'
                }
                value={criteriaText}
                onChange={(e) => setCriteriaText(e.target.value)}
                style={inputStyle}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {rubric.map((r, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 90px 1.4fr auto',
                    gap: '8px',
                    alignItems: 'center',
                  }}
                >
                  <input
                    placeholder="Criterion name"
                    value={r.criterion}
                    onChange={(e) => {
                      const next = [...rubric];
                      next[idx] = { ...r, criterion: e.target.value };
                      setRubric(next);
                    }}
                    style={inputStyle}
                  />
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={r.maxScore}
                    onChange={(e) => {
                      const next = [...rubric];
                      next[idx] = { ...r, maxScore: Number(e.target.value) || 10 };
                      setRubric(next);
                    }}
                    style={inputStyle}
                  />
                  <input
                    placeholder="Evaluator guidance description"
                    value={r.description}
                    onChange={(e) => {
                      const next = [...rubric];
                      next[idx] = { ...r, description: e.target.value };
                      setRubric(next);
                    }}
                    style={inputStyle}
                  />
                  <button
                    type="button"
                    onClick={() => setRubric(rubric.filter((_, i) => i !== idx))}
                    style={{
                      border: 'none',
                      background: 'none',
                      color: '#dc2626',
                      cursor: 'pointer',
                    }}
                    title="Remove criterion"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
            <div>
              <label style={labelStyle}>Post-Submission Reference Explanation (optional)</label>
              <input
                placeholder="Model solution guidance shown only in evaluation summary"
                value={explanation}
                onChange={(e) => setExplanation(e.target.value)}
                style={inputStyle}
              />
            </div>
          </div>
        )}

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: editingQuestion ? '1fr' : '1fr 1fr',
            gap: '12px',
          }}
        >
          <div>
            <label style={labelStyle}>Learner Hint (optional)</label>
            <input
              placeholder="Optional conceptual nudge for learners"
              value={hint}
              onChange={(e) => setHint(e.target.value)}
              style={inputStyle}
            />
          </div>
          {!editingQuestion && (
            <div>
              <label style={labelStyle}>Also Map Immediately Into Practice Set (optional)</label>
              <select
                value={attachSetId}
                onChange={(e) => setAttachSetId(e.target.value)}
                style={inputStyle}
              >
                <option value="">Save to Question Bank Only (Unmapped)</option>
                {availableSets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.difficulty} · #{s.setNumber} — {s.title} ({s.questionCount}/10)
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={saving}
            onClick={(e) => handleSubmit(e, 'DRAFT')}
            icon={<Save size={14} />}
          >
            Save as Draft
          </Button>
          <Button
            type="submit"
            variant="outline"
            size="sm"
            disabled={saving}
            icon={<Save size={14} />}
          >
            {saving
              ? 'Saving...'
              : editingQuestion
                ? `Update (${status})`
                : `Save Question (${status})`}
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={saving}
            onClick={(e) => handleSubmit(e, 'APPROVED')}
            icon={<CheckCircle2 size={14} />}
          >
            Approve &amp; Save
          </Button>
        </div>
      </form>
    </Surface>
  );
};
