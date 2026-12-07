import React, { useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Clock,
  Cpu,
  ExternalLink,
  FileText,
  HelpCircle,
  Layers,
  PlayCircle,
  Presentation,
  Sparkles,
  Award,
  ClipboardList,
  Video,
  X,
  Send,
  AlertCircle,
  Download,
} from 'lucide-react';
import {
  ClarityAssignmentItem,
  ClarityCourseDetail,
  ClarityCourseLevelSummary,
  ClarityCourseMaterialItem,
  ClarityQuizItem,
} from '../../types';
import { apiClient } from '../../api/client';
import { Surface } from '../common/Surface';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';

interface ClarityCourseWorkspaceProps {
  stream: {
    id: string;
    slug: string;
    title: string;
    tagline: string;
    description: string;
    category: string;
    accentColor: string;
  };
  courses: ClarityCourseDetail[];
  selectedCourseId: string;
  onSelectCourse: (courseId: string) => void;
  onBackToStreams: () => void;
  onOpenLevelQuestions: (level: ClarityCourseLevelSummary) => void;
  onOpenSubmissions: () => void;
  onRefreshCourse: () => Promise<void>;
}

const MATERIAL_GROUPS: Array<{
  type: 'PPT' | 'DOCUMENT' | 'HARDWARE_SPEC' | 'VIDEO';
  title: string;
  formats: string;
  emptyLabel: string;
  icon: React.ReactNode;
}> = [
  {
    type: 'PPT',
    title: 'PPT Presentations',
    formats: 'PPT / PPTX Decks',
    emptyLabel: 'No presentations published in this course yet.',
    icon: <Presentation size={18} />,
  },
  {
    type: 'DOCUMENT',
    title: 'Documents',
    formats: 'PDF / DOC / DOCX',
    emptyLabel: 'No study documents published in this course yet.',
    icon: <FileText size={18} />,
  },
  {
    type: 'HARDWARE_SPEC',
    title: 'Hardware Specifications',
    formats: 'Compute & Datasheets',
    emptyLabel: 'No hardware specification sheets published yet.',
    icon: <Cpu size={18} />,
  },
  {
    type: 'VIDEO',
    title: 'Summary Videos',
    formats: 'Concept Walkthroughs',
    emptyLabel: 'No summary videos published yet.',
    icon: <Video size={18} />,
  },
];

export const ClarityCourseWorkspace: React.FC<ClarityCourseWorkspaceProps> = ({
  stream,
  courses,
  selectedCourseId,
  onSelectCourse,
  onBackToStreams,
  onOpenLevelQuestions,
  onOpenSubmissions,
  onRefreshCourse,
}) => {
  const course = courses.find((c) => c.id === selectedCourseId) || courses[0] || null;

  const [viewingMaterial, setViewingMaterial] = useState<ClarityCourseMaterialItem | null>(null);
  const [markingMaterialId, setMarkingMaterialId] = useState<string | null>(null);
  const [downloadingMaterialId, setDownloadingMaterialId] = useState<string | null>(null);
  const [materialFileError, setMaterialFileError] = useState<string | null>(null);

  const formatMaterialSize = (bytes?: number | null): string => {
    if (!bytes || bytes <= 0) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const isPdfMaterial = (mat: ClarityCourseMaterialItem): boolean =>
    mat.mimeType?.toLowerCase() === 'application/pdf' ||
    mat.fileFormat?.trim().toUpperCase() === 'PDF';

  const handleDownloadMaterialFile = async (mat: ClarityCourseMaterialItem) => {
    setMaterialFileError(null);
    setDownloadingMaterialId(mat.id);
    try {
      const blob = await apiClient.fetchClarityMaterialBlob(mat.id, true);
      const blobUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = blobUrl;
      anchor.download =
        mat.originalFileName || `${mat.title}.${(mat.fileFormat || 'pdf').toLowerCase()}`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
    } catch (err: unknown) {
      setMaterialFileError(
        err instanceof Error ? err.message : 'Unable to download this material.'
      );
    } finally {
      setDownloadingMaterialId(null);
    }
  };

  // Interactive Quiz modal state
  const [activeQuiz, setActiveQuiz] = useState<ClarityQuizItem | null>(null);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, string>>({});
  const [quizSubmitting, setQuizSubmitting] = useState(false);
  const [quizResult, setQuizResult] = useState<{
    score: number;
    maxScore: number;
    percentage: number;
    passed: boolean;
    results: Array<{
      questionId: string;
      selectedOptionId: string;
      correctOptionId: string;
      isCorrect: boolean;
      explanation: string;
    }>;
  } | null>(null);
  const [quizError, setQuizError] = useState<string | null>(null);

  // Assignment drawer/modal state
  const [activeAssignment, setActiveAssignment] = useState<ClarityAssignmentItem | null>(null);
  const [assignmentText, setAssignmentText] = useState('');
  const [assignmentUrl, setAssignmentUrl] = useState('');
  const [assignmentSubmitting, setAssignmentSubmitting] = useState(false);
  const [assignmentFeedback, setAssignmentFeedback] = useState<string | null>(null);
  const [assignmentError, setAssignmentError] = useState<string | null>(null);

  const handleOpenMaterial = async (mat: ClarityCourseMaterialItem) => {
    setMaterialFileError(null);
    setViewingMaterial(mat);
    if (course) {
      try {
        await apiClient.recordClarityCourseProgress({
          streamId: stream.id,
          courseId: course.id,
          levelId: mat.levelId || undefined,
          lastMaterialId: mat.id,
        });
      } catch {
        // Non-blocking telemetry update
      }
    }
  };

  const handleMarkMaterialComplete = async (mat: ClarityCourseMaterialItem) => {
    if (!course) return;
    setMarkingMaterialId(mat.id);
    try {
      await apiClient.recordClarityCourseProgress({
        streamId: stream.id,
        courseId: course.id,
        levelId: mat.levelId || undefined,
        lastMaterialId: mat.id,
        markMaterialCompletedId: mat.id,
      });
      await onRefreshCourse();
    } finally {
      setMarkingMaterialId(null);
    }
  };

  const handleOpenQuiz = (quiz: ClarityQuizItem) => {
    setActiveQuiz(quiz);
    setQuizAnswers({});
    setQuizResult(null);
    setQuizError(null);
  };

  const handleSubmitQuiz = async () => {
    if (!activeQuiz) return;
    setQuizSubmitting(true);
    setQuizError(null);
    try {
      const res = await apiClient.submitClarityQuizAttempt(activeQuiz.id, quizAnswers);
      if (res?.success && res.attempt) {
        setQuizResult(res.attempt);
        await onRefreshCourse();
      } else {
        setQuizError(res?.error || 'Unable to submit quiz.');
      }
    } catch (err: unknown) {
      setQuizError(err instanceof Error ? err.message : 'Quiz submission failed.');
    } finally {
      setQuizSubmitting(false);
    }
  };

  const handleOpenAssignment = (asg: ClarityAssignmentItem) => {
    setActiveAssignment(asg);
    setAssignmentText(asg.latestSubmission?.submissionText || '');
    setAssignmentUrl(asg.latestSubmission?.attachmentUrl || '');
    setAssignmentFeedback(null);
    setAssignmentError(null);
  };

  const handleSubmitAssignment = async () => {
    if (!activeAssignment) return;
    setAssignmentSubmitting(true);
    setAssignmentError(null);
    setAssignmentFeedback(null);
    try {
      const res = await apiClient.submitClarityAssignment(activeAssignment.id, {
        submissionText: assignmentText,
        attachmentUrl: assignmentUrl.trim() || undefined,
      });
      if (res?.success) {
        setAssignmentFeedback('Assignment submitted to PostgreSQL cleanly.');
        await onRefreshCourse();
      } else {
        setAssignmentError(res?.error || 'Failed to submit assignment.');
      }
    } catch (err: unknown) {
      setAssignmentError(err instanceof Error ? err.message : 'Submission error.');
    } finally {
      setAssignmentSubmitting(false);
    }
  };

  if (!course) {
    return (
      <Surface variant="bordered" radius="lg" padding="lg">
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
            alignItems: 'flex-start',
          }}
        >
          <Button
            variant="outline"
            size="sm"
            icon={<ArrowLeft size={15} />}
            onClick={onBackToStreams}
          >
            Back to All Streams
          </Button>
          <h2 style={{ margin: 0, fontSize: '20px', color: 'var(--aiims-text-heading)' }}>
            {stream.title}
          </h2>
          <p style={{ margin: 0, fontSize: '14px', color: 'var(--aiims-text-secondary)' }}>
            No published courses exist in this stream yet. Check back once an administrator
            publishes a course.
          </p>
        </div>
      </Surface>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Top Breadcrumb & Course Switcher */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <Button
            variant="outline"
            size="sm"
            icon={<ArrowLeft size={15} />}
            onClick={onBackToStreams}
          >
            All Streams
          </Button>
          <span style={{ fontSize: '13px', color: 'var(--aiims-text-muted)' }}>
            Clarity / <strong style={{ color: 'var(--aiims-text-heading)' }}>{stream.title}</strong>
          </span>
        </div>

        <Button
          variant="secondary"
          size="sm"
          icon={<Award size={15} />}
          onClick={onOpenSubmissions}
        >
          My Clarity Submissions
        </Button>
      </div>

      {courses.length > 1 && (
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {courses.map((c) => {
            const isSelected = c.id === course.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => onSelectCourse(c.id)}
                style={{
                  padding: '8px 14px',
                  borderRadius: '10px',
                  border: isSelected ? '1.5px solid #2563eb' : '1px solid var(--aiims-border-card)',
                  backgroundColor: isSelected ? 'var(--aiims-card-sky-bg)' : 'var(--aiims-bg-card)',
                  color: isSelected ? '#1d4ed8' : 'var(--aiims-text-heading)',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {c.title}
              </button>
            );
          })}
        </div>
      )}

      {/* Course Overview Banner */}
      <div
        style={{
          borderRadius: '20px',
          padding: '24px 28px',
          background:
            'linear-gradient(135deg, rgba(37, 99, 235, 0.96) 0%, rgba(79, 70, 229, 0.95) 60%, rgba(14, 165, 233, 0.92) 100%)',
          color: '#ffffff',
          boxShadow: '0 14px 32px rgba(37, 99, 235, 0.18)',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            flexWrap: 'wrap',
            gap: '20px',
          }}
        >
          <div style={{ flex: '1 1 480px', minWidth: 0 }}>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
              <span
                style={{
                  padding: '4px 10px',
                  borderRadius: '9999px',
                  backgroundColor: 'rgba(255,255,255,0.18)',
                  fontSize: '11px',
                  fontWeight: 800,
                  letterSpacing: '0.05em',
                  textTransform: 'uppercase',
                }}
              >
                {stream.category}
              </span>
              <span
                style={{
                  padding: '4px 10px',
                  borderRadius: '9999px',
                  backgroundColor: 'rgba(255,255,255,0.14)',
                  fontSize: '11px',
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                }}
              >
                <Clock size={12} /> {course.estimatedHours} hrs estimated · No countdown timers
              </span>
            </div>

            <h1
              style={{
                margin: '0 0 8px',
                fontSize: '26px',
                fontWeight: 800,
                fontFamily: "'Fredoka', sans-serif",
                color: '#ffffff',
              }}
            >
              {course.title}
            </h1>
            <p
              style={{
                margin: 0,
                fontSize: '14px',
                lineHeight: 1.55,
                color: 'rgba(239, 246, 255, 0.94)',
                maxWidth: '700px',
              }}
            >
              {course.description || course.subtitle || stream.description}
            </p>
          </div>

          <div
            style={{
              minWidth: '220px',
              padding: '14px 18px',
              borderRadius: '14px',
              backgroundColor: 'rgba(15, 23, 42, 0.28)',
              border: '1px solid rgba(255,255,255,0.2)',
            }}
          >
            <div
              style={{
                fontSize: '11px',
                fontWeight: 700,
                opacity: 0.85,
                textTransform: 'uppercase',
              }}
            >
              Course Progress
            </div>
            <div style={{ fontSize: '24px', fontWeight: 800, margin: '4px 0' }}>
              {course.completedQuestions}/{course.totalQuestions} Questions
            </div>
            <div
              style={{
                height: '7px',
                borderRadius: '9999px',
                backgroundColor: 'rgba(255,255,255,0.2)',
                overflow: 'hidden',
                marginBottom: '6px',
              }}
            >
              <div
                style={{
                  width: `${course.progressPct}%`,
                  height: '100%',
                  backgroundColor: '#38bdf8',
                }}
              />
            </div>
            <div style={{ fontSize: '12px', opacity: 0.9 }}>
              {course.progressPct}% complete · {course.materials.length} materials
            </div>
          </div>
        </div>
      </div>

      {/* SECTION B1–B4: Study Materials (PPT Presentations, Documents, Hardware Specs, Summary Videos) */}
      <div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
            marginBottom: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <BookOpen size={18} style={{ color: '#2563eb' }} />
            <h2
              style={{
                margin: 0,
                fontSize: '18px',
                fontWeight: 800,
                color: 'var(--aiims-text-heading)',
              }}
            >
              Course Study Materials
            </h2>
          </div>
          <Badge variant="sky" size="sm">
            {course.materials.length} Published Resource{course.materials.length === 1 ? '' : 's'}
          </Badge>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
            gap: '14px',
          }}
        >
          {MATERIAL_GROUPS.map((group) => {
            const items = course.materials.filter((m) => m.materialType === group.type);
            return (
              <Surface key={group.type} variant="bordered" radius="lg" padding="md">
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: '10px',
                    gap: '8px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div
                      style={{
                        width: '36px',
                        height: '36px',
                        borderRadius: '10px',
                        backgroundColor: 'var(--aiims-card-sky-bg)',
                        border: '1px solid var(--aiims-card-sky-border)',
                        color: '#2563eb',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {group.icon}
                    </div>
                    <div>
                      <div
                        style={{
                          fontSize: '14px',
                          fontWeight: 800,
                          color: 'var(--aiims-text-heading)',
                        }}
                      >
                        {group.title}
                      </div>
                      <div style={{ fontSize: '11px', fontWeight: 600, color: '#2563eb' }}>
                        {group.formats}
                      </div>
                    </div>
                  </div>
                  <Badge variant={items.length > 0 ? 'sky' : 'neutral'} size="sm">
                    {items.length} {items.length === 1 ? 'item' : 'items'}
                  </Badge>
                </div>

                {items.length === 0 ? (
                  <div
                    style={{
                      padding: '10px 12px',
                      borderRadius: '10px',
                      backgroundColor: 'var(--aiims-bg-card-subtle)',
                      border: '1px dashed var(--aiims-border-card)',
                      fontSize: '12px',
                      color: 'var(--aiims-text-muted)',
                      lineHeight: 1.45,
                    }}
                  >
                    {group.emptyLabel}
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {items.map((item) => (
                      <div
                        key={item.id}
                        style={{
                          padding: '10px 12px',
                          borderRadius: '10px',
                          backgroundColor: 'var(--aiims-bg-card-subtle)',
                          border: '1px solid var(--aiims-border-card)',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '8px',
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div
                            style={{
                              fontSize: '13px',
                              fontWeight: 700,
                              color: 'var(--aiims-text-heading)',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '6px',
                            }}
                          >
                            {item.title}
                            {item.isCompleted && (
                              <CheckCircle2 size={14} style={{ color: '#059669', flexShrink: 0 }} />
                            )}
                          </div>
                          <div style={{ fontSize: '11.5px', color: 'var(--aiims-text-muted)' }}>
                            {item.originalFileName
                              ? `${item.originalFileName} · ${item.fileFormat}${item.fileSizeBytes ? ` · ${formatMaterialSize(item.fileSizeBytes)}` : ''}`
                              : `${item.fileFormat}${item.durationLabel ? ` · ${item.durationLabel}` : ''}`}
                          </div>
                        </div>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                            flexShrink: 0,
                          }}
                        >
                          {item.fileUrl && (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={downloadingMaterialId === item.id}
                              onClick={() => handleDownloadMaterialFile(item)}
                              icon={<Download size={13} />}
                            >
                              {downloadingMaterialId === item.id ? '...' : 'Download'}
                            </Button>
                          )}
                          <Button variant="sky" size="sm" onClick={() => handleOpenMaterial(item)}>
                            Open
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Surface>
            );
          })}
        </div>
      </div>

      {/* SECTION B6 & B7: Optional Quizzes & Course Assignments */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
          gap: '16px',
        }}
      >
        {/* Quizzes */}
        <Surface variant="bordered" radius="lg" padding="md">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '12px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <HelpCircle size={18} style={{ color: '#2563eb' }} />
              <h3
                style={{
                  margin: 0,
                  fontSize: '16px',
                  fontWeight: 800,
                  color: 'var(--aiims-text-heading)',
                }}
              >
                Optional Quizzes
              </h3>
            </div>
            <Badge variant="success" size="sm">
              {course.quizzes.length} Quiz{course.quizzes.length === 1 ? '' : 'zes'}
            </Badge>
          </div>

          {course.quizzes.length === 0 ? (
            <div
              style={{
                padding: '12px',
                borderRadius: '10px',
                backgroundColor: 'var(--aiims-bg-card-subtle)',
                border: '1px dashed var(--aiims-border-card)',
                fontSize: '12.5px',
                color: 'var(--aiims-text-muted)',
              }}
            >
              No optional concept quizzes published for this course yet. Quizzes never block your AI
              Wallet or Focus workspace.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {course.quizzes.map((qz) => (
                <div
                  key={qz.id}
                  style={{
                    padding: '12px',
                    borderRadius: '12px',
                    backgroundColor: 'var(--aiims-bg-card-subtle)',
                    border: '1px solid var(--aiims-border-card)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '10px',
                  }}
                >
                  <div>
                    <div
                      style={{
                        fontSize: '13.5px',
                        fontWeight: 700,
                        color: 'var(--aiims-text-heading)',
                      }}
                    >
                      {qz.title}
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--aiims-text-muted)' }}>
                      {qz.questionCount} Questions · Pass {qz.passingScore}%
                      {qz.latestAttempt ? ` · Last: ${qz.latestAttempt.percentage}%` : ''}
                    </div>
                  </div>
                  <Button variant="sky" size="sm" onClick={() => handleOpenQuiz(qz)}>
                    {qz.latestAttempt ? 'Retake' : 'Start Quiz'}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Surface>

        {/* Assignments */}
        <Surface variant="bordered" radius="lg" padding="md">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '12px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <ClipboardList size={18} style={{ color: '#4f46e5' }} />
              <h3
                style={{
                  margin: 0,
                  fontSize: '16px',
                  fontWeight: 800,
                  color: 'var(--aiims-text-heading)',
                }}
              >
                Course Assignments
              </h3>
            </div>
            <Badge variant="primary" size="sm">
              {course.assignments.length} Assignment{course.assignments.length === 1 ? '' : 's'}
            </Badge>
          </div>

          {course.assignments.length === 0 ? (
            <div
              style={{
                padding: '12px',
                borderRadius: '10px',
                backgroundColor: 'var(--aiims-bg-card-subtle)',
                border: '1px dashed var(--aiims-border-card)',
                fontSize: '12.5px',
                color: 'var(--aiims-text-muted)',
              }}
            >
              No course assignments published yet. Prompt engineering challenges below remain active
              across Beginner, Intermediate, and Advanced levels.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {course.assignments.map((asg) => (
                <div
                  key={asg.id}
                  style={{
                    padding: '12px',
                    borderRadius: '12px',
                    backgroundColor: 'var(--aiims-bg-card-subtle)',
                    border: '1px solid var(--aiims-border-card)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '10px',
                  }}
                >
                  <div>
                    <div
                      style={{
                        fontSize: '13.5px',
                        fontWeight: 700,
                        color: 'var(--aiims-text-heading)',
                      }}
                    >
                      {asg.title}
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--aiims-text-muted)' }}>
                      {asg.deliverableFormat} · Max {asg.maxScore} pts
                      {asg.latestSubmission ? ` · Status: ${asg.latestSubmission.status}` : ''}
                    </div>
                  </div>
                  <Button variant="primary" size="sm" onClick={() => handleOpenAssignment(asg)}>
                    {asg.latestSubmission ? 'View / Resubmit' : 'Submit'}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Surface>
      </div>

      {/* SECTION C: Learning Levels Below (Beginner, Intermediate, Advanced) */}
      <div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
            marginBottom: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Layers size={18} style={{ color: '#2563eb' }} />
            <h2
              style={{
                margin: 0,
                fontSize: '18px',
                fontWeight: 800,
                color: 'var(--aiims-text-heading)',
              }}
            >
              Learning Levels — Practice Questions
            </h2>
          </div>
          <span style={{ fontSize: '12.5px', color: 'var(--aiims-text-secondary)' }}>
            Select a level to launch its prompt engineering challenges (1st question per level free)
          </span>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            gap: '16px',
          }}
        >
          {course.levels.map((lvl) => {
            const pct =
              lvl.questionCount > 0
                ? Math.round((lvl.completedCount / lvl.questionCount) * 100)
                : 0;
            const tierBadgeVariant =
              lvl.difficulty === 'Hard'
                ? 'coral'
                : lvl.difficulty === 'Medium'
                  ? 'warning'
                  : 'success';

            return (
              <Surface key={lvl.id} variant="bordered" radius="lg" padding="md">
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    height: '100%',
                    justifyContent: 'space-between',
                    gap: '14px',
                  }}
                >
                  <div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        marginBottom: '8px',
                      }}
                    >
                      <Badge variant={tierBadgeVariant} size="sm">
                        Level {lvl.levelNumber} · {lvl.difficulty}
                      </Badge>
                      <Badge variant={lvl.questionCount > 0 ? 'sky' : 'neutral'} size="sm">
                        {lvl.questionCount} Question{lvl.questionCount === 1 ? '' : 's'}
                      </Badge>
                    </div>

                    <h3
                      style={{
                        margin: '0 0 4px',
                        fontSize: '17px',
                        fontWeight: 800,
                        color: 'var(--aiims-text-heading)',
                      }}
                    >
                      {lvl.title} — {lvl.questionCount} questions
                    </h3>
                    <div
                      style={{
                        fontSize: '12.5px',
                        fontWeight: 700,
                        color: '#2563eb',
                        marginBottom: '6px',
                      }}
                    >
                      {lvl.subtitle}
                    </div>
                    <p
                      style={{
                        margin: 0,
                        fontSize: '12.5px',
                        color: 'var(--aiims-text-secondary)',
                        lineHeight: 1.5,
                      }}
                    >
                      {lvl.description}
                    </p>
                  </div>

                  <div>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontSize: '12px',
                        color: 'var(--aiims-text-secondary)',
                        marginBottom: '6px',
                      }}
                    >
                      <span>
                        Completed:{' '}
                        <strong>
                          {lvl.completedCount}/{lvl.questionCount}
                        </strong>
                      </span>
                      <span>
                        {lvl.isFirstAttemptFree
                          ? '1st Question Free'
                          : `${lvl.costPerSubmission ?? 15} AC / submission`}
                      </span>
                    </div>
                    <div
                      style={{
                        height: '6px',
                        borderRadius: '9999px',
                        backgroundColor: 'var(--aiims-border-card)',
                        overflow: 'hidden',
                        marginBottom: '12px',
                      }}
                    >
                      <div
                        style={{
                          width: `${pct}%`,
                          height: '100%',
                          backgroundColor: '#2563eb',
                        }}
                      />
                    </div>
                    <Button
                      variant={lvl.questionCount > 0 ? 'sky' : 'outline'}
                      size="sm"
                      fullWidth
                      disabled={lvl.questionCount === 0}
                      icon={<PlayCircle size={15} />}
                      onClick={() => onOpenLevelQuestions(lvl)}
                    >
                      {lvl.questionCount > 0
                        ? `Open ${lvl.title} (${lvl.questionCount})`
                        : 'No Questions Published Yet'}
                    </Button>
                  </div>
                </div>
              </Surface>
            );
          })}
        </div>
      </div>

      {/* Inline Material Reader Modal */}
      {viewingMaterial && (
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
                width: 'min(680px, 90vw)',
                display: 'flex',
                flexDirection: 'column',
                gap: '14px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '10px',
                }}
              >
                <div>
                  <Badge variant="sky" size="sm">
                    {viewingMaterial.materialType} · {viewingMaterial.fileFormat}
                  </Badge>
                  <h3
                    style={{
                      margin: '6px 0 0',
                      fontSize: '18px',
                      fontWeight: 800,
                      color: 'var(--aiims-text-heading)',
                    }}
                  >
                    {viewingMaterial.title}
                  </h3>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setViewingMaterial(null)}
                  icon={<X size={15} />}
                >
                  Close
                </Button>
              </div>
              <p style={{ margin: 0, fontSize: '13.5px', color: 'var(--aiims-text-secondary)' }}>
                {viewingMaterial.description}
              </p>
              {viewingMaterial.contentBody && (
                <div
                  style={{
                    maxHeight: '320px',
                    overflowY: 'auto',
                    padding: '14px',
                    borderRadius: '10px',
                    backgroundColor: 'var(--aiims-bg-card-subtle)',
                    border: '1px solid var(--aiims-border-card)',
                    fontSize: '13px',
                    lineHeight: 1.6,
                    whiteSpace: 'pre-wrap',
                    color: 'var(--aiims-text-heading)',
                  }}
                >
                  {viewingMaterial.contentBody}
                </div>
              )}
              {viewingMaterial.fileUrl && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                    padding: '12px',
                    borderRadius: '10px',
                    backgroundColor: 'var(--aiims-bg-card-subtle)',
                    border: '1px solid var(--aiims-border-card)',
                  }}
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
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: '13px',
                          fontWeight: 700,
                          color: 'var(--aiims-text-heading)',
                          wordBreak: 'break-word',
                        }}
                      >
                        {viewingMaterial.originalFileName ||
                          `${viewingMaterial.title}.${(viewingMaterial.fileFormat || 'pdf').toLowerCase()}`}
                      </div>
                      <div style={{ fontSize: '11.5px', color: 'var(--aiims-text-muted)' }}>
                        {viewingMaterial.fileFormat}
                        {viewingMaterial.fileSizeBytes
                          ? ` · ${formatMaterialSize(viewingMaterial.fileSizeBytes)}`
                          : ''}
                      </div>
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        flexWrap: 'wrap',
                      }}
                    >
                      {isPdfMaterial(viewingMaterial) && (
                        <a
                          href={apiClient.getClarityMaterialFileUrl(viewingMaterial.id, false)}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{
                            color: '#2563eb',
                            fontWeight: 700,
                            fontSize: '12.5px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            textDecoration: 'none',
                          }}
                        >
                          Open in New Tab <ExternalLink size={13} />
                        </a>
                      )}
                      <Button
                        variant="sky"
                        size="sm"
                        disabled={downloadingMaterialId === viewingMaterial.id}
                        onClick={() => handleDownloadMaterialFile(viewingMaterial)}
                        icon={<Download size={14} />}
                      >
                        {downloadingMaterialId === viewingMaterial.id
                          ? 'Downloading...'
                          : 'Download File'}
                      </Button>
                    </div>
                  </div>

                  {isPdfMaterial(viewingMaterial) && (
                    <iframe
                      title={viewingMaterial.originalFileName || viewingMaterial.title}
                      src={apiClient.getClarityMaterialFileUrl(viewingMaterial.id, false)}
                      style={{
                        width: '100%',
                        height: '420px',
                        borderRadius: '8px',
                        border: '1px solid var(--aiims-border-card)',
                        backgroundColor: '#ffffff',
                      }}
                    />
                  )}

                  {materialFileError && (
                    <div style={{ fontSize: '12px', color: '#dc2626', fontWeight: 600 }}>
                      {materialFileError}
                    </div>
                  )}
                </div>
              )}

              {viewingMaterial.externalUrl && (
                <a
                  href={viewingMaterial.externalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    color: '#2563eb',
                    fontWeight: 700,
                    fontSize: '13px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  Open External Resource <ExternalLink size={14} />
                </a>
              )}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                {!viewingMaterial.isCompleted ? (
                  <Button
                    variant="sky"
                    size="sm"
                    disabled={markingMaterialId === viewingMaterial.id}
                    onClick={() => handleMarkMaterialComplete(viewingMaterial)}
                    icon={<CheckCircle2 size={14} />}
                  >
                    {markingMaterialId === viewingMaterial.id ? 'Saving...' : 'Mark as Completed'}
                  </Button>
                ) : (
                  <Badge variant="success" size="sm">
                    Completed
                  </Badge>
                )}
              </div>
            </div>
          </Surface>
        </div>
      )}

      {/* Optional Quiz Runner Modal */}
      {activeQuiz && (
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
                width: 'min(700px, 92vw)',
                maxHeight: '85vh',
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: '14px',
              }}
            >
              <div
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <div>
                  <Badge variant="success" size="sm">
                    Optional Concept Quiz · 0 AC
                  </Badge>
                  <h3
                    style={{
                      margin: '6px 0 0',
                      fontSize: '18px',
                      fontWeight: 800,
                      color: 'var(--aiims-text-heading)',
                    }}
                  >
                    {activeQuiz.title}
                  </h3>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setActiveQuiz(null)}
                  icon={<X size={15} />}
                >
                  Close
                </Button>
              </div>
              {quizError && (
                <div
                  style={{
                    padding: '10px',
                    borderRadius: '8px',
                    backgroundColor: '#fee2e2',
                    color: '#991b1b',
                    fontSize: '12.5px',
                  }}
                >
                  {quizError}
                </div>
              )}
              {quizResult && (
                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: '10px',
                    backgroundColor: quizResult.passed ? '#dcfce7' : '#fef3c7',
                    color: quizResult.passed ? '#166534' : '#92400e',
                    fontSize: '13.5px',
                    fontWeight: 700,
                  }}
                >
                  Score: {quizResult.score}/{quizResult.maxScore} ({quizResult.percentage}%) —{' '}
                  {quizResult.passed ? 'Passed' : 'Review explanations below'}
                </div>
              )}
              {activeQuiz.questions.map((qq, idx) => {
                const resItem = quizResult?.results.find((r) => r.questionId === qq.id);
                return (
                  <div
                    key={qq.id}
                    style={{
                      padding: '12px',
                      borderRadius: '10px',
                      backgroundColor: 'var(--aiims-bg-card-subtle)',
                      border: '1px solid var(--aiims-border-card)',
                    }}
                  >
                    <div
                      style={{
                        fontSize: '13.5px',
                        fontWeight: 700,
                        marginBottom: '8px',
                        color: 'var(--aiims-text-heading)',
                      }}
                    >
                      {idx + 1}. {qq.questionText}
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      {qq.options.map((opt) => (
                        <label
                          key={opt.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            fontSize: '13px',
                            cursor: 'pointer',
                          }}
                        >
                          <input
                            type="radio"
                            name={`quiz-q-${qq.id}`}
                            checked={quizAnswers[qq.id] === opt.id}
                            disabled={Boolean(quizResult)}
                            onChange={() =>
                              setQuizAnswers((prev) => ({ ...prev, [qq.id]: opt.id }))
                            }
                          />
                          <span>{opt.label}</span>
                        </label>
                      ))}
                    </div>
                    {resItem && (
                      <div
                        style={{
                          marginTop: '8px',
                          fontSize: '12px',
                          color: resItem.isCorrect ? '#166534' : '#991b1b',
                        }}
                      >
                        {resItem.isCorrect
                          ? 'Correct.'
                          : `Correct option: ${resItem.correctOptionId}.`}{' '}
                        {resItem.explanation}
                      </div>
                    )}
                  </div>
                );
              })}
              {!quizResult && (
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <Button
                    variant="sky"
                    size="sm"
                    disabled={quizSubmitting}
                    onClick={handleSubmitQuiz}
                    icon={<Sparkles size={14} />}
                  >
                    {quizSubmitting ? 'Grading...' : 'Submit Optional Quiz'}
                  </Button>
                </div>
              )}
            </div>
          </Surface>
        </div>
      )}

      {/* Course Assignment Modal */}
      {activeAssignment && (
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
                width: 'min(640px, 90vw)',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <div
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <h3
                  style={{
                    margin: 0,
                    fontSize: '18px',
                    fontWeight: 800,
                    color: 'var(--aiims-text-heading)',
                  }}
                >
                  {activeAssignment.title}
                </h3>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setActiveAssignment(null)}
                  icon={<X size={15} />}
                >
                  Close
                </Button>
              </div>
              <p
                style={{
                  margin: 0,
                  fontSize: '13px',
                  color: 'var(--aiims-text-secondary)',
                  whiteSpace: 'pre-wrap',
                }}
              >
                {activeAssignment.instructions || activeAssignment.description}
              </p>
              {assignmentError && (
                <div
                  style={{
                    padding: '10px',
                    borderRadius: '8px',
                    backgroundColor: '#fee2e2',
                    color: '#991b1b',
                    fontSize: '12.5px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <AlertCircle size={14} /> {assignmentError}
                </div>
              )}
              {assignmentFeedback && (
                <div
                  style={{
                    padding: '10px',
                    borderRadius: '8px',
                    backgroundColor: '#dcfce7',
                    color: '#166534',
                    fontSize: '12.5px',
                  }}
                >
                  {assignmentFeedback}
                </div>
              )}
              <textarea
                rows={6}
                placeholder="Write your assignment response or solution summary..."
                value={assignmentText}
                onChange={(e) => setAssignmentText(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  border: '1px solid var(--aiims-border-card)',
                  backgroundColor: 'var(--aiims-bg-card)',
                  color: 'var(--aiims-text-heading)',
                  fontSize: '13px',
                }}
              />
              <input
                type="url"
                placeholder="Optional deliverable link (GitHub / Doc / Slides URL)"
                value={assignmentUrl}
                onChange={(e) => setAssignmentUrl(e.target.value)}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: '10px',
                  border: '1px solid var(--aiims-border-card)',
                  backgroundColor: 'var(--aiims-bg-card)',
                  color: 'var(--aiims-text-heading)',
                  fontSize: '13px',
                }}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={assignmentSubmitting}
                  onClick={handleSubmitAssignment}
                  icon={<Send size={14} />}
                >
                  {assignmentSubmitting ? 'Submitting...' : 'Submit Assignment'}
                </Button>
              </div>
            </div>
          </Surface>
        </div>
      )}
    </div>
  );
};
