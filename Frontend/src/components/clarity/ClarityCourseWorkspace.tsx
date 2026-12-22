import React, { useEffect, useRef, useState } from 'react';
import { draftKeyFor } from '../../utils/draftStorage';
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Clock,
  Cpu,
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
import { ModalOverlay } from '../common/ModalOverlay';
import { ClarityResourceViewer } from './ClarityResourceViewer';
import { countWords, parseWordRange } from '../../utils/wordRange';
import { sanitizeExternalNavigationUrl } from '../../utils/urlSecurity';
import { pushViewParams, readViewParams } from '../../utils/viewParams';

const ASSIGNMENT_STATUS_LABEL: Record<string, string> = {
  submitted: 'Waiting for review',
  reviewed: 'Reviewed',
  revision_requested: 'Changes requested',
};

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
  onOpenFocus?: () => void;
}

const MATERIAL_GROUPS: Array<{
  type: 'PPT' | 'DOCUMENT' | 'HARDWARE_SPEC' | 'VIDEO';
  /** Colour family from the theme tints, so light and dark themes both work */
  tone: 'purple' | 'sky' | 'amber' | 'rose';
  title: string;
  formats: string;
  emptyLabel: string;
  icon: React.ReactNode;
}> = [
  {
    type: 'PPT',
    tone: 'purple',
    title: 'Presentations',
    formats: 'Slide notes and decks',
    emptyLabel: 'No presentations published yet.',
    icon: <Presentation size={18} />,
  },
  {
    type: 'DOCUMENT',
    tone: 'sky',
    title: 'Documents',
    formats: 'PDF / DOC / DOCX',
    emptyLabel: 'No documents published yet.',
    icon: <FileText size={18} />,
  },
  {
    type: 'HARDWARE_SPEC',
    tone: 'amber',
    title: 'Hardware Specifications',
    formats: 'Compute & datasheets',
    emptyLabel: 'No specification sheets published yet.',
    icon: <Cpu size={18} />,
  },
  {
    type: 'VIDEO',
    tone: 'rose',
    title: 'Summary Videos',
    formats: 'Concept walkthroughs',
    emptyLabel: 'No summary videos published yet.',
    icon: <Video size={18} />,
  },
];

/** Text-only presentations have no file behind them, so "PPTX" would promise a download. */
const describeFormat = (mat: ClarityCourseMaterialItem): string =>
  mat.materialType === 'PPT' && !mat.fileUrl && !mat.externalUrl ? 'Slide notes' : mat.fileFormat;

/** Items shown per material type before the "Show all" button */
const MATERIAL_PREVIEW_COUNT = 3;
/** Types with more items than this get a search box */
const MATERIAL_SEARCH_THRESHOLD = 8;

/** A linked document still needs a real summary; the server applies the same minimum. */
const MIN_LINK_SUMMARY_WORDS = 10;

const assignmentDraftKey = (id: string) => draftKeyFor(`aiims_clarity_assignment_draft_${id}`);

const readAssignmentDraft = (id: string): { text: string; url: string } | null => {
  try {
    const draft = JSON.parse(localStorage.getItem(assignmentDraftKey(id)) || 'null');
    return draft && typeof draft.text === 'string' && typeof draft.url === 'string' ? draft : null;
  } catch {
    return null;
  }
};

const writeAssignmentDraft = (id: string, draft: { text: string; url: string } | null) => {
  try {
    if (draft) localStorage.setItem(assignmentDraftKey(id), JSON.stringify(draft));
    else localStorage.removeItem(assignmentDraftKey(id));
  } catch {
    // Storage can be full or blocked; the open form still holds the text
  }
};

export const ClarityCourseWorkspace: React.FC<ClarityCourseWorkspaceProps> = ({
  stream,
  courses,
  selectedCourseId,
  onSelectCourse,
  onBackToStreams,
  onOpenLevelQuestions,
  onOpenSubmissions,
  onRefreshCourse,
  onOpenFocus,
}) => {
  const course = courses.find((c) => c.id === selectedCourseId) || courses[0] || null;
  const completedMaterials = course ? course.materials.filter((m) => m.isCompleted).length : 0;

  const [viewingMaterial, setViewingMaterial] = useState<ClarityCourseMaterialItem | null>(null);
  const [markingMaterialId, setMarkingMaterialId] = useState<string | null>(null);
  const [downloadingMaterialId, setDownloadingMaterialId] = useState<string | null>(null);
  const [materialFileError, setMaterialFileError] = useState<string | null>(null);
  // Types whose full list is open; long lists show their first few items until then
  const [expandedMaterialTypes, setExpandedMaterialTypes] = useState<string[]>([]);
  // Search text per material type, offered once a type has many items
  const [materialQueries, setMaterialQueries] = useState<Record<string, string>>({});

  const formatMaterialSize = (bytes?: number | null): string => {
    if (!bytes || bytes <= 0) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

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
  const [assignmentDraftRestored, setAssignmentDraftRestored] = useState(false);
  const [assignmentSubmitting, setAssignmentSubmitting] = useState(false);
  const [assignmentFeedback, setAssignmentFeedback] = useState<string | null>(null);
  const [assignmentError, setAssignmentError] = useState<string | null>(null);

  // Materials opened in this visit, shown as "Opened" before the course data is reloaded
  const [openedMaterialIds, setOpenedMaterialIds] = useState<Set<string>>(() => new Set());

  // The open material is kept in the URL (?material=<id>): refresh reopens it, and browser Back
  // returns to the course page instead of leaving the course
  const materialPushedRef = useRef(false);
  const handleOpenMaterial = async (mat: ClarityCourseMaterialItem) => {
    setMaterialFileError(null);
    const alreadyViewing = Boolean(readViewParams().material);
    pushViewParams({ ...readViewParams(), material: mat.id }, { replace: alreadyViewing });
    if (!alreadyViewing) materialPushedRef.current = true;
    setViewingMaterial(mat);
    setOpenedMaterialIds((prev) => (prev.has(mat.id) ? prev : new Set(prev).add(mat.id)));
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

  const closeMaterial = () => {
    setViewingMaterial(null);
    if (!readViewParams().material) return;
    if (materialPushedRef.current) {
      materialPushedRef.current = false;
      window.history.back();
    } else {
      pushViewParams({ ...readViewParams(), material: null }, { replace: true });
    }
  };

  // Back/Forward and refresh: show the material the URL names, or the course page
  const courseMaterials = course?.materials;
  useEffect(() => {
    const syncFromUrl = () => {
      const id = readViewParams().material;
      if (!id) {
        materialPushedRef.current = false;
        setViewingMaterial(null);
        return;
      }
      const found = courseMaterials?.find((m) => m.id === id);
      if (found) setViewingMaterial((open) => (open?.id === found.id ? open : found));
    };
    syncFromUrl();
    window.addEventListener('popstate', syncFromUrl);
    return () => window.removeEventListener('popstate', syncFromUrl);
  }, [courseMaterials]);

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
      setViewingMaterial((open) => (open?.id === mat.id ? { ...open, isCompleted: true } : open));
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

  const unansweredQuizCount = activeQuiz
    ? activeQuiz.questions.filter((qq) => !quizAnswers[qq.id]).length
    : 0;

  // Set at once, unlike state, so two clicks in the same instant send one request
  const quizSubmitLockRef = useRef(false);
  const quizScoreRef = useRef<HTMLDivElement>(null);
  // The score appears at the top of the window, so bring it into view and to keyboard focus
  useEffect(() => {
    if (!quizResult) return;
    quizScoreRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    quizScoreRef.current?.focus({ preventScroll: true });
  }, [quizResult]);

  const handleSubmitQuiz = async () => {
    if (!activeQuiz || unansweredQuizCount > 0 || quizSubmitLockRef.current) return;
    quizSubmitLockRef.current = true;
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
      quizSubmitLockRef.current = false;
      setQuizSubmitting(false);
    }
  };

  // Length limits stated in the assignment apply to text answers; a linked document has its own
  const assignmentWordRange = activeAssignment
    ? parseWordRange(activeAssignment.deliverableFormat, activeAssignment.instructions)
    : null;
  const assignmentWords = countWords(assignmentText);
  const isAssignmentLinkInvalid =
    assignmentUrl.trim().length > 0 && !sanitizeExternalNavigationUrl(assignmentUrl.trim());
  const hasAssignmentLink = assignmentUrl.trim().length > 0 && !isAssignmentLinkInvalid;
  const isAssignmentLengthValid =
    assignmentText.trim().length >= 5 &&
    (!assignmentWordRange ||
      (hasAssignmentLink && assignmentWords >= MIN_LINK_SUMMARY_WORDS) ||
      (assignmentWords >= assignmentWordRange.min && assignmentWords <= assignmentWordRange.max));
  // An evaluated assignment is final: the server accepts no new version
  const isAssignmentReviewed = activeAssignment?.latestSubmission?.status === 'reviewed';
  const assignmentDirty =
    assignmentText !== (activeAssignment?.latestSubmission?.submissionText || '') ||
    assignmentUrl !== (activeAssignment?.latestSubmission?.attachmentUrl || '');

  const handleOpenAssignment = (asg: ClarityAssignmentItem) => {
    setActiveAssignment(asg);
    const draft = readAssignmentDraft(asg.id);
    setAssignmentText(draft?.text ?? asg.latestSubmission?.submissionText ?? '');
    setAssignmentUrl(draft?.url ?? asg.latestSubmission?.attachmentUrl ?? '');
    setAssignmentDraftRestored(Boolean(draft));
    setAssignmentFeedback(null);
    setAssignmentError(null);
  };

  // Unsent text survives closing the window, whichever way it was closed
  useEffect(() => {
    if (!activeAssignment || assignmentFeedback) return;
    writeAssignmentDraft(
      activeAssignment.id,
      assignmentDirty ? { text: assignmentText, url: assignmentUrl } : null
    );
  }, [activeAssignment, assignmentFeedback, assignmentDirty, assignmentText, assignmentUrl]);

  const handleSubmitAssignment = async () => {
    if (!activeAssignment || !isAssignmentLengthValid || isAssignmentLinkInvalid) return;
    const rawUrl = assignmentUrl.trim();
    let safeAttachmentUrl: string | undefined;
    if (rawUrl) {
      const checkedUrl = sanitizeExternalNavigationUrl(rawUrl);
      if (!checkedUrl) {
        setAssignmentError('Attachment link must be a valid http:// or https:// URL.');
        return;
      }
      safeAttachmentUrl = checkedUrl;
    }
    setAssignmentSubmitting(true);
    setAssignmentError(null);
    setAssignmentFeedback(null);
    try {
      const res = await apiClient.submitClarityAssignment(activeAssignment.id, {
        submissionText: assignmentText,
        attachmentUrl: safeAttachmentUrl,
      });
      if (res?.success) {
        writeAssignmentDraft(activeAssignment.id, null);
        setAssignmentDraftRestored(false);
        setAssignmentFeedback('Assignment submitted.');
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

  // An opened study material fills the course area, with every item of its category beside it
  if (viewingMaterial) {
    const group =
      MATERIAL_GROUPS.find((g) => g.type === viewingMaterial.materialType) || MATERIAL_GROUPS[1];
    const groupItems = course.materials.filter(
      (m) => m.materialType === viewingMaterial.materialType
    );
    return (
      <ClarityResourceViewer
        material={viewingMaterial}
        items={groupItems.length > 0 ? groupItems : [viewingMaterial]}
        group={group}
        streamTitle={stream.title}
        courseTitle={course.title}
        formatLabel={describeFormat(viewingMaterial)}
        onSelect={handleOpenMaterial}
        onBack={closeMaterial}
        onMarkComplete={handleMarkMaterialComplete}
        isMarking={markingMaterialId === viewingMaterial.id}
        isDownloading={downloadingMaterialId === viewingMaterial.id}
        onDownload={handleDownloadMaterialFile}
        fileError={materialFileError}
        fetchFile={(mat, variant) => apiClient.fetchClarityMaterialBlob(mat.id, false, variant)}
        formatSize={formatMaterialSize}
      />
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
              {course.progressPct}% complete · {course.materials.length} material
              {course.materials.length === 1 ? '' : 's'}
            </div>
          </div>
        </div>
      </div>

      {/* SECTION B1–B4: Study Materials (PPT Presentations, Documents, Hardware Specs, Summary Videos) */}
      <section aria-labelledby="clarity-materials-heading" className="aiims-material-section">
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
            marginBottom: '16px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div className="aiims-material-icon" data-tone="sky" style={{ width: 40, height: 40 }}>
              <BookOpen size={19} />
            </div>
            <div>
              <h2
                id="clarity-materials-heading"
                style={{
                  margin: 0,
                  fontSize: '18px',
                  fontWeight: 800,
                  color: 'var(--aiims-text-heading)',
                }}
              >
                Course Study Materials
              </h2>
              <div style={{ fontSize: '12.5px', color: 'var(--aiims-text-secondary)' }}>
                Slides, reading, reference sheets and videos for this course
              </div>
            </div>
          </div>
          {course.materials.length > 0 && (
            <div style={{ minWidth: '170px' }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: '12px',
                  fontWeight: 700,
                  color: 'var(--aiims-text-secondary)',
                  marginBottom: '6px',
                }}
              >
                <span>
                  {completedMaterials} of {course.materials.length} completed
                </span>
                <span>{Math.round((completedMaterials / course.materials.length) * 100)}%</span>
              </div>
              <div
                role="progressbar"
                aria-label="Study materials completed"
                aria-valuemin={0}
                aria-valuemax={course.materials.length}
                aria-valuenow={completedMaterials}
                className="aiims-material-progress"
              >
                <div
                  style={{ width: `${(completedMaterials / course.materials.length) * 100}%` }}
                />
              </div>
            </div>
          )}
        </div>

        <div className="aiims-material-grid">
          {MATERIAL_GROUPS.map((group) => {
            const items = course.materials.filter((m) => m.materialType === group.type);
            const isExpanded = expandedMaterialTypes.includes(group.type);
            const query = (materialQueries[group.type] || '').trim().toLowerCase();
            const matchingItems = query
              ? items.filter((m) => m.title.toLowerCase().includes(query))
              : items;
            const visibleItems = isExpanded
              ? matchingItems
              : matchingItems.slice(0, MATERIAL_PREVIEW_COUNT);
            const hiddenCount = items.length - Math.min(items.length, MATERIAL_PREVIEW_COUNT);
            return (
              <div key={group.type} className="aiims-material-card" data-tone={group.tone}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div className="aiims-material-icon" data-tone={group.tone}>
                    {group.icon}
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        fontSize: '14.5px',
                        fontWeight: 800,
                        color: 'var(--aiims-text-heading)',
                        lineHeight: 1.25,
                      }}
                    >
                      {group.title}
                    </div>
                    <div style={{ fontSize: '11.5px', color: 'var(--aiims-text-muted)' }}>
                      {group.formats}
                    </div>
                  </div>
                  <span
                    className="aiims-material-count"
                    data-tone={group.tone}
                    aria-label={`${items.length} ${items.length === 1 ? 'item' : 'items'}`}
                  >
                    {items.length}
                  </span>
                </div>

                {items.length === 0 ? (
                  <div className="aiims-material-empty">{group.emptyLabel}</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {items.length > MATERIAL_SEARCH_THRESHOLD && (
                      <input
                        type="search"
                        className="aiims-material-search"
                        value={materialQueries[group.type] || ''}
                        onChange={(e) =>
                          setMaterialQueries((q) => ({ ...q, [group.type]: e.target.value }))
                        }
                        placeholder={`Search ${items.length} ${group.title.toLowerCase()}`}
                        aria-label={`Search ${group.title.toLowerCase()}`}
                      />
                    )}
                    {query && matchingItems.length === 0 && (
                      <div className="aiims-material-empty">Nothing matches your search.</div>
                    )}
                    <div className="aiims-material-list" data-expanded={isExpanded}>
                      {visibleItems.map((item) => (
                        <div key={item.id} className="aiims-material-row">
                          <div
                            style={{
                              fontSize: '13.5px',
                              fontWeight: 700,
                              color: 'var(--aiims-text-heading)',
                              lineHeight: 1.35,
                              overflowWrap: 'anywhere',
                            }}
                          >
                            {item.title}
                          </div>
                          <div
                            style={{
                              fontSize: '11.5px',
                              color: 'var(--aiims-text-muted)',
                              marginTop: '2px',
                              overflowWrap: 'anywhere',
                            }}
                          >
                            {item.originalFileName
                              ? `${item.fileFormat}${item.fileSizeBytes ? ` · ${formatMaterialSize(item.fileSizeBytes)}` : ''}`
                              : `${describeFormat(item)}${item.durationLabel ? ` · ${item.durationLabel}` : ''}`}
                          </div>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '8px',
                              marginTop: '10px',
                            }}
                          >
                            {item.isCompleted ? (
                              <span className="aiims-material-status" data-done="true">
                                <CheckCircle2 size={13} /> Completed
                              </span>
                            ) : item.isOpened || openedMaterialIds.has(item.id) ? (
                              <span className="aiims-material-status" data-opened="true">
                                Opened
                              </span>
                            ) : (
                              <span className="aiims-material-status">Not opened yet</span>
                            )}
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              {item.fileUrl && (
                                <button
                                  type="button"
                                  className="aiims-material-action"
                                  disabled={downloadingMaterialId === item.id}
                                  onClick={() => handleDownloadMaterialFile(item)}
                                  aria-label={`Download ${item.title}`}
                                  title="Download"
                                >
                                  <Download size={14} />
                                </button>
                              )}
                              <button
                                type="button"
                                className="aiims-material-action"
                                data-primary="true"
                                data-tone={group.tone}
                                onClick={() => handleOpenMaterial(item)}
                                aria-label={`Open ${item.title}`}
                              >
                                {group.type === 'VIDEO' ? 'Watch' : 'Open'}
                                <ArrowUpRight size={14} />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                    {matchingItems.length > MATERIAL_PREVIEW_COUNT && (
                      <button
                        type="button"
                        className="aiims-material-more"
                        aria-expanded={isExpanded}
                        onClick={() =>
                          setExpandedMaterialTypes((open) =>
                            isExpanded
                              ? open.filter((t) => t !== group.type)
                              : [...open, group.type]
                          )
                        }
                      >
                        {isExpanded
                          ? 'Show fewer'
                          : `Show all ${items.length} ${group.title.toLowerCase()} (+${hiddenCount})`}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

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
                      {qz.questionCount} Question{qz.questionCount === 1 ? '' : 's'} · Pass{' '}
                      {qz.passingScore}%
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
                      {asg.latestSubmission
                        ? ` · Status: ${ASSIGNMENT_STATUS_LABEL[asg.latestSubmission.status] || asg.latestSubmission.status}`
                        : ''}
                      {asg.latestSubmission?.status === 'reviewed' &&
                      typeof asg.latestSubmission.score === 'number'
                        ? ` · Score: ${asg.latestSubmission.score}/${asg.maxScore}`
                        : ''}
                    </div>
                  </div>
                  <Button variant="primary" size="sm" onClick={() => handleOpenAssignment(asg)}>
                    {asg.latestSubmission?.status === 'reviewed'
                      ? 'View Result'
                      : asg.latestSubmission
                        ? 'View / Resubmit'
                        : 'Submit'}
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
            Select a level to launch its prompt engineering challenges (first question free at each
            difficulty level, counted across all courses)
          </span>
        </div>

        {course.levels.every((lvl) => lvl.questionCount === 0) && (
          <div
            role="status"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '12px',
              padding: '12px 16px',
              marginBottom: '16px',
              borderRadius: '12px',
              backgroundColor: 'var(--aiims-card-sky-bg)',
              border: '1px solid var(--aiims-card-sky-border)',
              color: 'var(--aiims-card-sky-text)',
              fontSize: '13px',
            }}
          >
            <span>
              Practice questions for this course are coming soon. You can study the materials now,
              and Focus sets also count toward unlocking your AI Wallet.
            </span>
            {onOpenFocus && (
              <Button variant="sky" size="sm" onClick={onOpenFocus}>
                Practise in Focus
              </Button>
            )}
          </div>
        )}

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
                        : 'Coming Soon'}
                    </Button>
                  </div>
                </div>
              </Surface>
            );
          })}
        </div>
      </div>

      {/* Optional Quiz Runner Modal */}
      {activeQuiz && (
        <ModalOverlay
          label={activeQuiz.title}
          onClose={() => setActiveQuiz(null)}
          busy={quizSubmitting}
          closeOnBackdrop={Boolean(quizResult) || Object.keys(quizAnswers).length === 0}
        >
          <Surface variant="bordered" radius="lg" padding="lg">
            <div
              style={{
                width: 'min(700px, calc(100vw - 88px))',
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
                  disabled={quizSubmitting}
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
                  ref={quizScoreRef}
                  tabIndex={-1}
                  role="status"
                  data-testid="quiz-score"
                  style={{
                    padding: '12px 14px',
                    borderRadius: '10px',
                    backgroundColor: quizResult.passed
                      ? 'var(--aiims-tint-emerald-bg)'
                      : 'var(--aiims-tint-amber-bg)',
                    color: quizResult.passed
                      ? 'var(--aiims-tint-emerald-text)'
                      : 'var(--aiims-tint-amber-text)',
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
                            cursor: quizResult ? 'default' : 'pointer',
                            padding: '4px 8px',
                            borderRadius: '8px',
                            ...(resItem?.correctOptionId === opt.id
                              ? {
                                  backgroundColor: 'var(--aiims-tint-emerald-bg)',
                                  color: 'var(--aiims-tint-emerald-text)',
                                  fontWeight: 700,
                                }
                              : resItem && quizAnswers[qq.id] === opt.id
                                ? {
                                    backgroundColor: 'var(--aiims-tint-rose-bg)',
                                    color: 'var(--aiims-tint-rose-text)',
                                  }
                                : {}),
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
                          <span>
                            {opt.label}
                            {resItem?.correctOptionId === opt.id && ' (correct answer)'}
                            {resItem &&
                              !resItem.isCorrect &&
                              quizAnswers[qq.id] === opt.id &&
                              ' (your answer)'}
                          </span>
                        </label>
                      ))}
                    </div>
                    {resItem && (
                      <div
                        style={{
                          marginTop: '8px',
                          fontSize: '12px',
                          color: resItem.isCorrect
                            ? 'var(--aiims-tint-emerald-text)'
                            : 'var(--aiims-tint-rose-text)',
                        }}
                      >
                        {resItem.isCorrect
                          ? 'Correct.'
                          : `Correct answer: ${
                              qq.options.find((opt) => opt.id === resItem.correctOptionId)?.label ||
                              'see the explanation'
                            }.`}{' '}
                        {resItem.explanation}
                      </div>
                    )}
                  </div>
                );
              })}
              {!quizResult && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'flex-end',
                    flexWrap: 'wrap',
                    gap: '10px',
                  }}
                >
                  {unansweredQuizCount > 0 && (
                    <span style={{ fontSize: '12px', color: 'var(--aiims-text-secondary)' }}>
                      {unansweredQuizCount} {unansweredQuizCount === 1 ? 'question' : 'questions'}{' '}
                      left to answer
                    </span>
                  )}
                  <Button
                    variant="sky"
                    size="sm"
                    disabled={quizSubmitting || unansweredQuizCount > 0}
                    onClick={handleSubmitQuiz}
                    icon={<Sparkles size={14} />}
                  >
                    {quizSubmitting ? 'Grading...' : 'Submit Optional Quiz'}
                  </Button>
                </div>
              )}
            </div>
          </Surface>
        </ModalOverlay>
      )}

      {/* Course Assignment Modal */}
      {activeAssignment && (
        <ModalOverlay
          label={activeAssignment.title}
          onClose={() => setActiveAssignment(null)}
          busy={assignmentSubmitting}
          closeOnBackdrop={!assignmentDirty}
        >
          <Surface variant="bordered" radius="lg" padding="lg">
            <div
              style={{
                width: 'min(640px, calc(100vw - 88px))',
                maxHeight: 'calc(100dvh - 96px)',
                overflowY: 'auto',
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
                  disabled={assignmentSubmitting}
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
              {activeAssignment.latestSubmission?.feedback && (
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: '8px',
                    border: '1px solid var(--aiims-border-card)',
                    backgroundColor: 'var(--aiims-bg-card-subtle)',
                    color: 'var(--aiims-text-body)',
                    fontSize: '13px',
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  <strong>Evaluator feedback</strong>
                  {'\n'}
                  {activeAssignment.latestSubmission.feedback}
                </div>
              )}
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
                aria-label="Assignment response"
                aria-describedby="assignment-word-count"
                placeholder="Write your assignment response or solution summary..."
                value={assignmentText}
                readOnly={isAssignmentReviewed}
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
              <div
                id="assignment-word-count"
                style={{
                  fontSize: '12px',
                  fontWeight: 600,
                  color: isAssignmentLengthValid
                    ? 'var(--aiims-tint-emerald-text)'
                    : assignmentWords > 0
                      ? 'var(--aiims-tint-rose-text)'
                      : 'var(--aiims-text-secondary)',
                }}
              >
                {assignmentWords.toLocaleString('en-US')} {assignmentWords === 1 ? 'word' : 'words'}
                {assignmentWordRange
                  ? ` · ${assignmentWordRange.min.toLocaleString('en-US')} to ${assignmentWordRange.max.toLocaleString('en-US')} required. If your answer is in a linked document, add the link and a summary of at least ${MIN_LINK_SUMMARY_WORDS} words.`
                  : !isAssignmentLengthValid
                    ? ' · Write your response to submit.'
                    : ''}
              </div>
              <input
                type="url"
                aria-label="Deliverable link"
                aria-invalid={isAssignmentLinkInvalid}
                placeholder="Optional deliverable link (GitHub / Doc / Slides URL)"
                value={assignmentUrl}
                readOnly={isAssignmentReviewed}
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
              {isAssignmentLinkInvalid && (
                <div
                  role="alert"
                  style={{ fontSize: '12px', color: 'var(--aiims-tint-rose-text)' }}
                >
                  Enter a full link that starts with https:// or http://, or leave this empty.
                </div>
              )}
              {assignmentDraftRestored && !assignmentFeedback && (
                <div
                  role="status"
                  style={{ fontSize: '12px', color: 'var(--aiims-text-secondary)' }}
                >
                  Your unsent draft was restored on this device.
                </div>
              )}
              {!isAssignmentReviewed && (
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={
                      assignmentSubmitting || !isAssignmentLengthValid || isAssignmentLinkInvalid
                    }
                    onClick={handleSubmitAssignment}
                    icon={<Send size={14} />}
                  >
                    {assignmentSubmitting ? 'Submitting...' : 'Submit Assignment'}
                  </Button>
                </div>
              )}
            </div>
          </Surface>
        </ModalOverlay>
      )}
    </div>
  );
};
