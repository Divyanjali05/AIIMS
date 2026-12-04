import React, { useEffect, useState } from 'react';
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
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';

interface AdminFocusSetRow {
  id: string;
  slug: string;
  setNumber: number;
  difficulty: 'Easy' | 'Medium' | 'Hard';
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
  }>;
  _count?: { attempts: number };
}

export const AdminFocusSetsView: React.FC = () => {
  const [sets, setSets] = useState<AdminFocusSetRow[]>([]);
  const [selectedSetId, setSelectedSetId] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [previewSet, setPreviewSet] = useState<AdminFocusSetRow | null>(null);

  // Create / Edit Set form
  const [setDifficulty, setSetDifficulty] = useState<'Easy' | 'Medium' | 'Hard'>('Easy');
  const [setNumber, setSetNumber] = useState(3);
  const [setTitle, setSetTitle] = useState('');
  const [setDesc, setSetDesc] = useState('');
  const [setDurationMin, setSetDurationMin] = useState(10);

  // Add Question form
  const [qType, setQType] = useState<'MCQ' | 'PROMPT'>('MCQ');
  const [qTitle, setQTitle] = useState('');
  const [qPrompt, setQPrompt] = useState('');
  const [qInstructions, setQInstructions] = useState('');
  const [optA, setOptA] = useState('');
  const [optB, setOptB] = useState('');
  const [optC, setOptC] = useState('');
  const [optD, setOptD] = useState('');
  const [correctOpt, setCorrectOpt] = useState('A');
  const [qExplanation, setQExplanation] = useState('');

  const loadSets = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiClient.adminListFocusSets();
      if (res?.success && Array.isArray(res.sets)) {
        setSets(res.sets);
        if (!selectedSetId && res.sets[0]) {
          setSelectedSetId(res.sets[0].id);
        }
      } else {
        setErrorMsg(res?.error || 'Failed to load Focus sets.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error loading Focus sets.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSets();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedSet = sets.find((s) => s.id === selectedSetId) || sets[0] || null;

  const handleSaveSet = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiClient.adminUpsertFocusSet({
        setNumber: Number(setNumber) || 1,
        difficulty: setDifficulty,
        title: setTitle.trim(),
        description: setDesc.trim(),
        durationSeconds: Math.max(60, (Number(setDurationMin) || 10) * 60),
        isPublished: false,
      });
      if (res?.success) {
        setSuccessMsg(`Focus set "${res.set.title}" created as Draft.`);
        setSetTitle('');
        setSetDesc('');
        setSelectedSetId(res.set.id);
        await loadSets();
      } else {
        setErrorMsg(res?.error || 'Failed to create Focus set.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save set.');
    }
  };

  const handleTogglePublish = async (row: AdminFocusSetRow) => {
    setErrorMsg(null);
    try {
      const res = await apiClient.adminToggleFocusSetPublish(row.id, !row.isPublished);
      if (res?.success) {
        setSuccessMsg(`${row.title} is now ${!row.isPublished ? 'Published' : 'Unpublished'}.`);
        await loadSets();
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update publish status.');
    }
  };

  const handleOpenPreview = async (setId: string) => {
    try {
      const res = await apiClient.adminPreviewFocusSet(setId);
      if (res?.success && res.set) {
        setPreviewSet(res.set);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to preview set.');
    }
  };

  const handleAddQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSet) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    const options =
      qType === 'MCQ'
        ? [
            { id: 'A', label: optA.trim() },
            { id: 'B', label: optB.trim() },
            ...(optC.trim() ? [{ id: 'C', label: optC.trim() }] : []),
            ...(optD.trim() ? [{ id: 'D', label: optD.trim() }] : []),
          ].filter((o) => o.label.length > 0)
        : [];

    try {
      const res = await apiClient.adminUpsertFocusSetQuestion(selectedSet.id, {
        questionType: qType,
        title: qTitle.trim(),
        promptText: qPrompt.trim(),
        instructions: qInstructions.trim(),
        options,
        correctOptionId: qType === 'MCQ' ? correctOpt : null,
        explanation: qExplanation.trim(),
        expectedCriteria: qType === 'PROMPT' ? ['Follows task instructions clearly'] : [],
      });
      if (res?.success) {
        setSuccessMsg(`Added question "${qTitle}" to ${selectedSet.title}.`);
        setQTitle('');
        setQPrompt('');
        setQInstructions('');
        setOptA('');
        setOptB('');
        setOptC('');
        setOptD('');
        setQExplanation('');
        await loadSets();
      } else {
        setErrorMsg(res?.error || 'Could not add question.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to add question.');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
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
              color: 'var(--text-primary, #0f172a)',
            }}
          >
            Focus Practice Sets Management
          </h2>
          <p
            style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-secondary, #64748b)' }}
          >
            Super Admin authoring for Focus sets, MCQ/Prompt questions, answer keys, explanations,
            and publish controls. Historical attempts remain preserved.
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={loadSets} icon={<RefreshCw size={14} />}>
          {loading ? 'Refreshing...' : 'Refresh'}
        </Button>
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
            backgroundColor: '#dcfce7',
            color: '#166534',
            fontSize: '13px',
            display: 'flex',
            gap: '8px',
            alignItems: 'center',
          }}
        >
          <CheckCircle2 size={15} /> {successMsg}
        </div>
      )}

      {/* Sets Selector Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))',
          gap: '12px',
        }}
      >
        {sets.map((s) => {
          const isSel = s.id === selectedSet?.id;
          return (
            <div
              key={s.id}
              style={{
                padding: '14px',
                borderRadius: '12px',
                border: isSel ? '2px solid #7c3aed' : '1px solid var(--border-color, #e2e8f0)',
                backgroundColor: 'var(--surface-primary, #ffffff)',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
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
                  color: 'var(--text-primary, #0f172a)',
                }}
              >
                {s.title}
              </button>
              <div style={{ fontSize: '12px', color: 'var(--text-secondary, #64748b)' }}>
                {s.questions.length} Questions · {Math.round(s.durationSeconds / 60)} min ·{' '}
                {s._count?.attempts ?? 0} attempts
              </div>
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
                  variant={s.isPublished ? 'secondary' : 'primary'}
                  size="sm"
                  icon={s.isPublished ? <Lock size={13} /> : <Globe size={13} />}
                  onClick={() => handleTogglePublish(s)}
                >
                  {s.isPublished ? 'Unpublish' : 'Publish'}
                </Button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Selected Set Question List */}
      {selectedSet && (
        <Surface variant="bordered" radius="lg" padding="md">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '12px',
            }}
          >
            <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800 }}>
              {selectedSet.title} — Questions ({selectedSet.questions.length})
            </h3>
            <Badge variant="purple" size="sm">
              {selectedSet.difficulty}
            </Badge>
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
                  border: '1px solid var(--border-color, #e2e8f0)',
                  gap: '10px',
                }}
              >
                <div>
                  <div style={{ fontSize: '13.5px', fontWeight: 700 }}>
                    {idx + 1}. {q.title}{' '}
                    <Badge variant="neutral" size="sm">
                      {q.questionType}
                    </Badge>
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary, #64748b)' }}>
                    {q.questionType === 'MCQ'
                      ? `Correct: ${q.correctOptionId || 'N/A'} · ${(q.options || []).length} options`
                      : `Linked QuestionBank: ${q.questionId || 'Custom Prompt'}`}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await apiClient.adminDeleteFocusSetQuestion(q.id);
                    await loadSets();
                  }}
                  title="Remove from future attempts (historical results preserved)"
                  style={{
                    border: 'none',
                    background: 'none',
                    color: '#dc2626',
                    cursor: 'pointer',
                  }}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
          </div>
        </Surface>
      )}

      {/* Admin Authoring Forms */}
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
              style={{
                fontSize: '15px',
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Target size={16} /> Create Focus Question Set
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <select
                value={setDifficulty}
                onChange={(e) => setSetDifficulty(e.target.value as 'Easy' | 'Medium' | 'Hard')}
                style={{
                  flex: 1,
                  padding: '8px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-color, #e2e8f0)',
                }}
              >
                <option value="Easy">Easy</option>
                <option value="Medium">Medium</option>
                <option value="Hard">Hard</option>
              </select>
              <input
                type="number"
                min={1}
                max={30}
                value={setNumber}
                onChange={(e) => setSetNumber(Number(e.target.value))}
                placeholder="Set # (1-30)"
                style={{
                  width: '100px',
                  padding: '8px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-color, #e2e8f0)',
                }}
              />
              <input
                type="number"
                min={1}
                max={120}
                value={setDurationMin}
                onChange={(e) => setSetDurationMin(Number(e.target.value))}
                placeholder="Minutes"
                style={{
                  width: '90px',
                  padding: '8px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-color, #e2e8f0)',
                }}
              />
            </div>
            <input
              required
              placeholder="Set Title (e.g., Easy Practice Set 3)"
              value={setTitle}
              onChange={(e) => setSetTitle(e.target.value)}
              style={{
                padding: '8px 10px',
                borderRadius: '8px',
                border: '1px solid var(--border-color, #e2e8f0)',
              }}
            />
            <input
              placeholder="Description"
              value={setDesc}
              onChange={(e) => setSetDesc(e.target.value)}
              style={{
                padding: '8px 10px',
                borderRadius: '8px',
                border: '1px solid var(--border-color, #e2e8f0)',
              }}
            />
            <Button type="submit" variant="primary" size="sm" icon={<Plus size={14} />}>
              Create Set (Draft)
            </Button>
          </form>
        </Surface>

        <Surface variant="bordered" radius="lg" padding="md">
          <form
            onSubmit={handleAddQuestion}
            style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}
          >
            <div style={{ fontSize: '15px', fontWeight: 800 }}>
              Add Question to {selectedSet?.title || 'Selected Set'}
            </div>
            <select
              value={qType}
              onChange={(e) => setQType(e.target.value as 'MCQ' | 'PROMPT')}
              style={{
                padding: '8px',
                borderRadius: '8px',
                border: '1px solid var(--border-color, #e2e8f0)',
              }}
            >
              <option value="MCQ">MCQ (Multiple Choice with Answer &amp; Explanation)</option>
              <option value="PROMPT">Prompt / Analytical Open Response</option>
            </select>
            <input
              required
              placeholder="Question Title"
              value={qTitle}
              onChange={(e) => setQTitle(e.target.value)}
              style={{
                padding: '8px 10px',
                borderRadius: '8px',
                border: '1px solid var(--border-color, #e2e8f0)',
              }}
            />
            <textarea
              required
              rows={2}
              placeholder="Question Description"
              value={qPrompt}
              onChange={(e) => setQPrompt(e.target.value)}
              style={{
                padding: '8px 10px',
                borderRadius: '8px',
                border: '1px solid var(--border-color, #e2e8f0)',
              }}
            />
            <input
              placeholder="Instructions (optional)"
              value={qInstructions}
              onChange={(e) => setQInstructions(e.target.value)}
              style={{
                padding: '8px 10px',
                borderRadius: '8px',
                border: '1px solid var(--border-color, #e2e8f0)',
              }}
            />
            {qType === 'MCQ' && (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                  <input
                    required
                    placeholder="Option A"
                    value={optA}
                    onChange={(e) => setOptA(e.target.value)}
                    style={{
                      padding: '7px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-color, #e2e8f0)',
                    }}
                  />
                  <input
                    required
                    placeholder="Option B"
                    value={optB}
                    onChange={(e) => setOptB(e.target.value)}
                    style={{
                      padding: '7px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-color, #e2e8f0)',
                    }}
                  />
                  <input
                    placeholder="Option C"
                    value={optC}
                    onChange={(e) => setOptC(e.target.value)}
                    style={{
                      padding: '7px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-color, #e2e8f0)',
                    }}
                  />
                  <input
                    placeholder="Option D"
                    value={optD}
                    onChange={(e) => setOptD(e.target.value)}
                    style={{
                      padding: '7px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-color, #e2e8f0)',
                    }}
                  />
                </div>
                <select
                  value={correctOpt}
                  onChange={(e) => setCorrectOpt(e.target.value)}
                  style={{
                    padding: '8px',
                    borderRadius: '8px',
                    border: '1px solid var(--border-color, #e2e8f0)',
                  }}
                >
                  <option value="A">Correct Answer: A</option>
                  <option value="B">Correct Answer: B</option>
                  <option value="C">Correct Answer: C</option>
                  <option value="D">Correct Answer: D</option>
                </select>
                <input
                  placeholder="Answer Explanation"
                  value={qExplanation}
                  onChange={(e) => setQExplanation(e.target.value)}
                  style={{
                    padding: '8px 10px',
                    borderRadius: '8px',
                    border: '1px solid var(--border-color, #e2e8f0)',
                  }}
                />
              </>
            )}
            <Button type="submit" variant="primary" size="sm" icon={<Plus size={14} />}>
              Add Question to Set
            </Button>
          </form>
        </Surface>
      </div>

      {/* Preview Set Modal */}
      {previewSet && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.6)',
            zIndex: 90,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <Surface variant="bordered" radius="lg" padding="lg">
            <div
              style={{
                width: 'min(720px, 92vw)',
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
                  Admin Preview: {previewSet.title} ({previewSet.difficulty})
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
                    border: '1px solid var(--border-color, #e2e8f0)',
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: '14px' }}>
                    {idx + 1}. {q.title} ({q.questionType})
                  </div>
                  <div
                    style={{
                      fontSize: '13px',
                      marginTop: '4px',
                      color: 'var(--text-secondary, #64748b)',
                    }}
                  >
                    {q.promptText}
                  </div>
                  {q.questionType === 'MCQ' && (
                    <div style={{ fontSize: '12.5px', marginTop: '6px', color: '#059669' }}>
                      Correct Option: <strong>{q.correctOptionId}</strong> · {q.explanation}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Surface>
        </div>
      )}
    </div>
  );
};
