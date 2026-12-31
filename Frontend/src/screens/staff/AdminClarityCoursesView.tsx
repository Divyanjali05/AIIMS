import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Plus,
  RefreshCw,
  Wrench,
  FileText,
  Layers,
  Trash2,
  CheckCircle2,
  AlertCircle,
  UploadCloud,
  X,
  ExternalLink,
  Download,
  Edit3,
  Eye,
  Send,
  Save,
  ClipboardList,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { sanitizeHttpUrl } from '../../utils/urlSecurity';
import { ClarityLevelQuestionModal } from '../../components/staff/ClarityLevelQuestionModal';
import {
  ClarityPdfCopyField,
  type ClarityPdfCopy,
} from '../../components/staff/ClarityPdfCopyField';
import { ClarityBulkMaterialUpload } from '../../components/staff/ClarityBulkMaterialUpload';
import {
  MAX_CLARITY_MATERIAL_UPLOAD_MB,
  canHavePdfCopy,
  getMaterialTypeFormatSpec,
  isUploadFormatCompatibleWithType,
  validateClarityMaterialFile,
} from '../../utils/clarityMaterialFormats';
import { ModalOverlay } from '../../components/common/ModalOverlay';
import { InlineAlert } from '../../components/common/InlineAlert';
import { pluralize } from '../../utils/pluralize';

interface AdminMaterialRow {
  id: string;
  materialType: string;
  title: string;
  description?: string;
  fileFormat: string;
  fileUrl?: string | null;
  storageKey?: string | null;
  originalFileName?: string | null;
  mimeType?: string | null;
  fileSizeBytes?: number | null;
  uploadedAt?: string | null;
  externalUrl?: string | null;
  contentBody?: string | null;
  isPublished?: boolean;
  previewStorageKey?: string | null;
  previewFileSizeBytes?: number | null;
}

interface AdminToolLinkRow {
  id: string;
  toolId?: string | null;
  toolName?: string | null;
  toolUrl?: string | null;
  roleInCourse: string;
  usageNotes?: string;
  tool?: {
    id: string;
    name: string;
    category: string;
    officialWebsite?: string | null;
    websiteUrl?: string | null;
    shortDescription?: string | null;
    description?: string | null;
  } | null;
}

interface AdminStreamRow {
  id: string;
  slug: string;
  title: string;
  tagline: string;
  description: string;
  category: string;
  isPublished: boolean;
  courses: Array<{
    id: string;
    slug: string;
    title: string;
    subtitle: string;
    description?: string;
    estimatedHours: number;
    isPublished: boolean;
    levels: Array<{
      id: string;
      slug: string;
      title: string;
      difficulty: string;
      legacyTopic?: string | null;
      questionLinks: Array<{
        questionId: string;
        question: {
          questionId: string;
          title: string;
          topic: string;
          level: string;
          questionType?: string;
          status: string;
        };
      }>;
    }>;
    materials: AdminMaterialRow[];
    aiToolLinks: AdminToolLinkRow[];
    quizzes: Array<{ id: string; title: string; questions: Array<{ id: string }> }>;
    assignments: Array<{ id: string; title: string; maxScore: number }>;
  }>;
}

interface PendingClarityUpload {
  storageKey: string;
  originalFileName: string;
  fileFormat: string;
  mimeType: string;
  fileSizeBytes: number;
  uploadedAt: string;
}

interface DraftWorkflowMaterial {
  localKey: string;
  id?: string | null;
  title: string;
  materialType:
    'PDF' | 'PPT' | 'DOC' | 'NOTES' | 'SUMMARY' | 'LINK' | 'VIDEO' | 'DOCUMENT' | 'HARDWARE_SPEC';
  fileFormat: string;
  description: string;
  externalUrl: string;
  contentBody: string;
  storageKey: string | null;
  originalFileName: string | null;
  mimeType: string | null;
  fileSizeBytes: number | null;
  uploadedAt: string | null;
  fileUrl: string | null;
  previewObjectUrl: string | null;
  isUploading: boolean;
  uploadProgress: number;
  uploadError: string | null;
  isPublished: boolean;
}

interface DraftWorkflowAiTool {
  localKey: string;
  id?: string | null;
  toolName: string;
  toolUrl: string;
  usageNotes: string;
  roleInCourse: string;
  isPublished: boolean;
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

function formatFileSize(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const STREAM_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function slugifyStreamTitle(title: string): string {
  return title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function validateHttpUrl(rawUrl: string): string | null {
  return sanitizeHttpUrl(rawUrl);
}

function createEmptyWorkflowMaterial(): DraftWorkflowMaterial {
  return {
    localKey: `mat-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    id: null,
    title: '',
    materialType: 'PDF',
    fileFormat: 'PDF',
    description: '',
    externalUrl: '',
    contentBody: '',
    storageKey: null,
    originalFileName: null,
    mimeType: null,
    fileSizeBytes: null,
    uploadedAt: null,
    fileUrl: null,
    previewObjectUrl: null,
    isUploading: false,
    uploadProgress: 0,
    uploadError: null,
    isPublished: true,
  };
}

function createEmptyWorkflowTool(): DraftWorkflowAiTool {
  return {
    localKey: `tool-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    id: null,
    toolName: '',
    toolUrl: '',
    usageNotes: '',
    roleInCourse: 'Recommended Tool',
    isPublished: true,
  };
}

export const AdminClarityCoursesView: React.FC = () => {
  const [streams, setStreams] = useState<AdminStreamRow[]>([]);
  const [selectedStreamId, setSelectedStreamId] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [expandedLevelIds, setExpandedLevelIds] = useState<string[]>([]);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Full Create / Edit Stream Workflow State
  const [workflowMode, setWorkflowMode] = useState<'create' | 'edit' | null>(null);
  const [editingStreamId, setEditingStreamId] = useState<string | null>(null);
  const [wfTitle, setWfTitle] = useState('');
  const [wfSlug, setWfSlug] = useState('');
  const [wfSlugTouched, setWfSlugTouched] = useState(false);
  const [wfCategory, setWfCategory] = useState('AI Fundamentals');
  const [wfTagline, setWfTagline] = useState('');
  const [wfDescription, setWfDescription] = useState('');
  const [wfEstimatedHours, setWfEstimatedHours] = useState<number>(4);
  const [wfMaterials, setWfMaterials] = useState<DraftWorkflowMaterial[]>([]);
  const [wfAiTools, setWfAiTools] = useState<DraftWorkflowAiTool[]>([]);
  const [slugCheckState, setSlugCheckState] = useState<{
    checking: boolean;
    available: boolean;
    reason?: string;
  }>({ checking: false, available: true });
  const [isSavingWorkflow, setIsSavingWorkflow] = useState(false);
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [confirmDeleteStream, setConfirmDeleteStream] = useState<AdminStreamRow | null>(null);
  const [isDeletingStream, setIsDeletingStream] = useState(false);

  // Inline Edit Modal for Single Material / Tool (Selected Stream View)
  const [editingSingleTool, setEditingSingleTool] = useState<{
    courseId: string;
    linkId: string;
    toolName: string;
    toolUrl: string;
    usageNotes: string;
  } | null>(null);
  const [editingSingleMaterial, setEditingSingleMaterial] = useState<{
    id: string;
    title: string;
    materialType:
      'PDF' | 'PPT' | 'DOC' | 'VIDEO' | 'NOTES' | 'SUMMARY' | 'LINK' | 'DOCUMENT' | 'HARDWARE_SPEC';
    description: string;
    externalUrl: string;
    contentBody: string;
    isPublished: boolean;
    storageKey: string | null;
    originalFileName: string | null;
    fileFormat: string;
    mimeType: string | null;
    fileSizeBytes: number | null;
    isUploading: boolean;
    uploadProgress: number;
    uploadError: string | null;
    previewStorageKey: string | null;
    previewFileSizeBytes: number | null;
    previewNew: ClarityPdfCopy | null;
    isUploadingPreview: boolean;
  } | null>(null);

  // Quick Add Material form
  const [matCourseId, setMatCourseId] = useState('');
  const [matType, setMatType] = useState<'PPT' | 'DOCUMENT' | 'HARDWARE_SPEC' | 'VIDEO'>('PPT');
  const [matTitle, setMatTitle] = useState('');
  const [matFormat, setMatFormat] = useState('PPTX');
  const [matContent, setMatContent] = useState('');
  const [matUrl, setMatUrl] = useState('');
  const [matIsPublished, setMatIsPublished] = useState(true);
  const [isPublishingMat, setIsPublishingMat] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [selectedFileMeta, setSelectedFileMeta] = useState<{ name: string; size: number } | null>(
    null
  );
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [isUploadingFile, setIsUploadingFile] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadedFile, setUploadedFile] = useState<PendingClarityUpload | null>(null);
  const [matPdfCopy, setMatPdfCopy] = useState<ClarityPdfCopy | null>(null);
  const [isUploadingPdfCopy, setIsUploadingPdfCopy] = useState(false);
  /** The server's real per-file limit (lower when files are kept in the database) */
  const [serverMaxUploadMb, setServerMaxUploadMb] = useState<number | null>(null);
  const maxUploadMb = serverMaxUploadMb ?? MAX_CLARITY_MATERIAL_UPLOAD_MB;

  // Quick Link AI Tool form
  const [toolCourseId, setToolCourseId] = useState('');
  const [toolNameInput, setToolNameInput] = useState('');
  const [toolUrlInput, setToolUrlInput] = useState('');
  const [toolNotesInput, setToolNotesInput] = useState('');
  const [isLinkingTool, setIsLinkingTool] = useState(false);

  // Scoped Learning-Level Question Editor modal
  const [activeQuestionLevelId, setActiveQuestionLevelId] = useState<string | null>(null);

  const loadAdminStreams = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiClient.adminListClarityStreams();
      if (res?.success && Array.isArray(res.streams)) {
        setStreams(res.streams);
        const firstStream =
          res.streams.find((s: AdminStreamRow) => s.id === selectedStreamId) || res.streams[0];
        if (firstStream) {
          setSelectedStreamId(firstStream.id);
          if (firstStream.courses[0]) {
            setMatCourseId(firstStream.courses[0].id);
            setToolCourseId(firstStream.courses[0].id);
          }
        } else {
          setSelectedStreamId('');
        }
      } else {
        setErrorMsg(res?.error || 'Failed to load Clarity streams.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error loading Clarity courses.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAdminStreams();
  }, []);

  // Debounced live slug uniqueness check when workflow editor is open
  useEffect(() => {
    if (!workflowMode) return;
    const clean = wfSlug.trim().toLowerCase();
    if (clean.length < 2 || !STREAM_SLUG_PATTERN.test(clean)) {
      setSlugCheckState({
        checking: false,
        available: false,
        reason:
          clean.length === 0
            ? undefined
            : 'Use at least 2 lowercase letters or numbers, with single hyphens between words only.',
      });
      return;
    }

    let cancelled = false;
    setSlugCheckState({ checking: true, available: true });
    const timer = setTimeout(async () => {
      try {
        const res = await apiClient.adminCheckClarityStreamSlug(
          clean,
          editingStreamId || undefined
        );
        if (!cancelled) {
          setSlugCheckState({
            checking: false,
            available: Boolean(res?.available),
            reason: res?.reason,
          });
        }
      } catch {
        if (!cancelled) {
          setSlugCheckState({ checking: false, available: true });
        }
      }
    }, 280);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [wfSlug, workflowMode, editingStreamId]);

  const selectedStream = streams.find((s) => s.id === selectedStreamId) || streams[0] || null;
  const activeCourse = selectedStream?.courses[0] || null;

  const openCreateWorkflow = () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setWorkflowMode('create');
    setEditingStreamId(null);
    setWfTitle('');
    setWfSlug('');
    setWfSlugTouched(false);
    setWfCategory('AI Fundamentals');
    setWfTagline('');
    setWfDescription('');
    setWfEstimatedHours(4);
    setWfMaterials([]);
    setWfAiTools([]);
    setSlugCheckState({ checking: false, available: true });
  };

  const openEditWorkflow = (stream: AdminStreamRow) => {
    const primaryCourse = stream.courses[0];
    setErrorMsg(null);
    setSuccessMsg(null);
    setWorkflowMode('edit');
    setEditingStreamId(stream.id);
    setWfTitle(stream.title);
    setWfSlug(stream.slug);
    setWfSlugTouched(true);
    setWfCategory(stream.category || 'AI Fundamentals');
    setWfTagline(stream.tagline || '');
    setWfDescription(stream.description || primaryCourse?.description || '');
    setWfEstimatedHours(primaryCourse?.estimatedHours || 4);
    setWfMaterials(
      (primaryCourse?.materials || []).map((m) => ({
        localKey: m.id,
        id: m.id,
        title: m.title,
        materialType: (m.materialType as DraftWorkflowMaterial['materialType']) || 'PDF',
        fileFormat: m.fileFormat || 'PDF',
        description: m.description || '',
        externalUrl: m.externalUrl || '',
        contentBody: m.contentBody || '',
        storageKey: m.storageKey || null,
        originalFileName: m.originalFileName || null,
        mimeType: m.mimeType || null,
        fileSizeBytes: m.fileSizeBytes ?? null,
        uploadedAt: m.uploadedAt || null,
        fileUrl: m.fileUrl || null,
        previewObjectUrl: null,
        isUploading: false,
        uploadProgress: m.storageKey ? 100 : 0,
        uploadError: null,
        isPublished: m.isPublished !== false,
      }))
    );
    setWfAiTools(
      (primaryCourse?.aiToolLinks || []).map((t) => ({
        localKey: t.id,
        id: t.id,
        toolName: t.toolName || t.tool?.name || '',
        toolUrl: t.toolUrl || t.tool?.officialWebsite || t.tool?.websiteUrl || '',
        usageNotes: t.usageNotes || '',
        roleInCourse: t.roleInCourse || 'Recommended Tool',
        isPublished: true,
      }))
    );
    setSlugCheckState({ checking: false, available: true });
  };

  const closeWorkflow = () => {
    wfMaterials.forEach((m) => {
      if (m.previewObjectUrl) URL.revokeObjectURL(m.previewObjectUrl);
    });
    setWorkflowMode(null);
    setEditingStreamId(null);
  };

  const handleWorkflowMaterialFile = async (localKey: string, file: File) => {
    const currentRow = wfMaterials.find((m) => m.localKey === localKey);
    const matTypeForRow = currentRow?.materialType || 'PDF';
    const validationErr = validateClarityMaterialFile(file, matTypeForRow);
    if (validationErr) {
      setWfMaterials((prev) =>
        prev.map((m) =>
          m.localKey === localKey
            ? {
                ...m,
                uploadError: validationErr,
                isUploading: false,
                uploadProgress: 0,
              }
            : m
        )
      );
      return;
    }

    if (currentRow?.previewObjectUrl) {
      URL.revokeObjectURL(currentRow.previewObjectUrl);
    }
    const localPreviewUrl = file.type === 'application/pdf' ? URL.createObjectURL(file) : null;

    setWfMaterials((prev) =>
      prev.map((m) =>
        m.localKey === localKey
          ? {
              ...m,
              isUploading: true,
              uploadProgress: 5,
              uploadError: null,
              previewObjectUrl: localPreviewUrl,
            }
          : m
      )
    );

    try {
      const targetCourseId = workflowMode === 'edit' ? activeCourse?.id : undefined;
      const res = await apiClient.adminUploadClarityMaterialFile(file, targetCourseId, {
        materialType: matTypeForRow,
        onProgress: (pct) => {
          setWfMaterials((prev) =>
            prev.map((m) => (m.localKey === localKey ? { ...m, uploadProgress: pct } : m))
          );
        },
      });
      if (res?.success && res.upload) {
        setWfMaterials((prev) =>
          prev.map((m) => {
            if (m.localKey !== localKey) return m;
            const autoTitle =
              m.title.trim() ||
              file.name
                .replace(/\.[^.]+$/, '')
                .replace(/[_-]+/g, ' ')
                .trim();
            return {
              ...m,
              title: autoTitle,
              fileFormat: res.upload.fileFormat,
              storageKey: res.upload.storageKey,
              originalFileName: res.upload.originalFileName,
              mimeType: res.upload.mimeType,
              fileSizeBytes: res.upload.fileSizeBytes,
              uploadedAt: res.upload.uploadedAt,
              isUploading: false,
              uploadProgress: 100,
              uploadError: null,
            };
          })
        );
      } else {
        setWfMaterials((prev) =>
          prev.map((m) =>
            m.localKey === localKey
              ? {
                  ...m,
                  isUploading: false,
                  uploadProgress: 0,
                  uploadError: 'Upload failed cleanly; please try again.',
                }
              : m
          )
        );
      }
    } catch (err: unknown) {
      setWfMaterials((prev) =>
        prev.map((m) =>
          m.localKey === localKey
            ? {
                ...m,
                isUploading: false,
                uploadProgress: 0,
                uploadError: err instanceof Error ? err.message : 'File upload failed.',
              }
            : m
        )
      );
    }
  };

  // Validate Complete Stream Workflow readiness
  const getWorkflowValidationIssues = (): string[] => {
    const issues: string[] = [];
    if (wfTitle.trim().length < 2) {
      issues.push('Stream Name must be at least 2 characters.');
    }
    const cleanSlug = wfSlug.trim().toLowerCase();
    if (!STREAM_SLUG_PATTERN.test(cleanSlug)) {
      issues.push(
        'Stream Slug must use lowercase letters and numbers, with single hyphens between words only.'
      );
    } else if (slugCheckState.checking) {
      issues.push('Checking Stream Slug uniqueness...');
    } else if (!slugCheckState.available) {
      issues.push(slugCheckState.reason || 'Stream Slug is already in use.');
    }
    if (wfCategory.trim().length < 2) {
      issues.push('Category / Domain is required.');
    }

    wfMaterials.forEach((m, idx) => {
      const label = m.title.trim() || `Study Material #${idx + 1}`;
      if (m.isUploading) {
        issues.push(`${label}: waiting for file upload to finish.`);
      }
      if (m.uploadError) {
        issues.push(`${label}: ${m.uploadError}`);
      }
      if (m.title.trim().length < 2) {
        issues.push(`Study Material #${idx + 1}: Material Title is required.`);
      }
      if (m.externalUrl.trim() && !validateHttpUrl(m.externalUrl)) {
        issues.push(`${label}: External Resource URL must be a valid http:// or https:// URL.`);
      }
      if (!m.storageKey && !m.fileUrl && !m.externalUrl.trim() && !m.contentBody.trim()) {
        issues.push(
          `${label}: upload a document, enter an external resource URL, or add summary content.`
        );
      }
    });

    const seenToolNames = new Set<string>();
    const seenToolUrls = new Set<string>();
    wfAiTools.forEach((t, idx) => {
      const cleanName = t.toolName.trim();
      const label = cleanName || `AI Tool #${idx + 1}`;
      if (!cleanName) {
        issues.push(`AI Tool #${idx + 1}: Tool Name is required.`);
      } else {
        const cmpName = cleanName.toLowerCase();
        if (seenToolNames.has(cmpName)) {
          issues.push(`Duplicate AI Tool name "${cleanName}".`);
        }
        seenToolNames.add(cmpName);
      }
      const normalized = validateHttpUrl(t.toolUrl);
      if (!normalized) {
        issues.push(`${label}: enter a valid http:// or https:// URL.`);
      } else {
        const cmpUrl = normalized.replace(/\/+$/, '').toLowerCase();
        if (seenToolUrls.has(cmpUrl)) {
          issues.push(`Duplicate AI Tool URL "${t.toolUrl.trim()}".`);
        }
        seenToolUrls.add(cmpUrl);
      }
    });

    return issues;
  };

  const workflowIssues = workflowMode ? getWorkflowValidationIssues() : [];
  const canSubmitWorkflow =
    workflowMode !== null && workflowIssues.length === 0 && !isSavingWorkflow;

  const handleSubmitWorkflow = async (publish: boolean) => {
    const issues = getWorkflowValidationIssues();
    if (issues.length > 0) {
      setErrorMsg(issues[0]);
      return;
    }

    setIsSavingWorkflow(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiClient.adminSaveCompleteClarityStream({
        streamId: workflowMode === 'edit' ? editingStreamId : null,
        slug: wfSlug.trim().toLowerCase(),
        title: wfTitle.trim(),
        tagline: wfTagline.trim(),
        description: wfDescription.trim(),
        category: wfCategory.trim(),
        estimatedHours: Number(wfEstimatedHours) || 4,
        isPublished: publish,
        materials: wfMaterials.map((m) => ({
          id: m.id || undefined,
          materialType: m.materialType,
          title: m.title.trim(),
          description: m.description.trim(),
          fileFormat: m.fileFormat || 'PDF',
          fileUrl: m.fileUrl,
          storageKey: m.storageKey,
          originalFileName: m.originalFileName,
          mimeType: m.mimeType,
          fileSizeBytes: m.fileSizeBytes,
          uploadedAt: m.uploadedAt,
          externalUrl: m.externalUrl.trim() || null,
          contentBody: m.contentBody.trim() || null,
          isPublished: publish ? m.isPublished : false,
        })),
        aiTools: wfAiTools.map((t) => ({
          id: t.id || undefined,
          toolName: t.toolName.trim(),
          toolUrl: validateHttpUrl(t.toolUrl) || t.toolUrl.trim(),
          usageNotes: t.usageNotes.trim(),
          roleInCourse: t.roleInCourse || 'Recommended Tool',
          isPublished: publish,
        })),
      });

      if (res?.success && res.stream) {
        const actionWord = publish
          ? workflowMode === 'edit'
            ? 'updated & published'
            : 'created & published'
          : workflowMode === 'edit'
            ? 'updated as Draft'
            : 'saved as Draft';
        setSuccessMsg(`Clarity Stream "${res.stream.title}" ${actionWord} successfully.`);
        setSelectedStreamId(res.stream.id);
        closeWorkflow();
        await loadAdminStreams();
      } else {
        setErrorMsg(res?.error || 'Could not save Clarity stream workflow.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save Clarity stream.');
    } finally {
      setIsSavingWorkflow(false);
    }
  };

  const handleToggleStreamPublish = async (stream: AdminStreamRow) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    const nextPublished = !stream.isPublished;
    try {
      const res = await apiClient.adminUpsertClarityStream({
        slug: stream.slug,
        title: stream.title,
        tagline: stream.tagline,
        description: stream.description,
        category: stream.category,
        isPublished: nextPublished,
      });
      if (res?.success) {
        setSuccessMsg(
          nextPublished
            ? `Stream "${stream.title}" is now Published on the Student Portal.`
            : `Stream "${stream.title}" moved to Draft (hidden from students).`
        );
        await loadAdminStreams();
      } else {
        setErrorMsg(res?.error || 'Failed to update stream publication status.');
      }
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to update stream publication status.'
      );
    }
  };

  const handleConfirmDeleteStream = async () => {
    if (!confirmDeleteStream) return;
    setIsDeletingStream(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiClient.adminDeleteClarityStream(confirmDeleteStream.id);
      if (res?.success) {
        setSuccessMsg(
          `Clarity Stream "${confirmDeleteStream.title}" and its linked materials/tools were moved to the Permanent Recycle Bin.`
        );
        setConfirmDeleteStream(null);
        await loadAdminStreams();
      } else {
        setErrorMsg(res?.error || 'Failed to move Clarity stream to Recycle Bin.');
      }
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to move Clarity stream to Recycle Bin.'
      );
    } finally {
      setIsDeletingStream(false);
    }
  };

  // Quick Single-Material Upload & Creation Handlers
  const handleFileUploadSelected = async (file: File) => {
    setUploadError(null);
    setErrorMsg(null);
    setSuccessMsg(null);

    const validationErr = validateClarityMaterialFile(file, matType);
    if (validationErr) {
      setSelectedFileMeta({ name: file.name, size: file.size });
      setUploadedFile(null);
      setUploadProgress(0);
      setUploadError(validationErr);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    if (uploadAbortRef.current) {
      uploadAbortRef.current.abort();
    }
    if (uploadedFile?.storageKey) {
      apiClient.adminDeleteUploadedClarityFile(uploadedFile.storageKey).catch(() => {});
      setUploadedFile(null);
    }

    const controller = new AbortController();
    uploadAbortRef.current = controller;
    const targetCourseId = matCourseId || activeCourse?.id;

    setSelectedFileMeta({ name: file.name, size: file.size });
    setUploadProgress(0);
    setIsUploadingFile(true);

    try {
      const res = await apiClient.adminUploadClarityMaterialFile(file, targetCourseId, {
        materialType: matType,
        onProgress: (pct) => setUploadProgress(pct),
        signal: controller.signal,
      });
      if (typeof res?.maxUploadMb === 'number') setServerMaxUploadMb(res.maxUploadMb);
      if (res?.success && res.upload) {
        setUploadedFile(res.upload);
        setMatFormat(res.upload.fileFormat);
        if (!matTitle.trim()) {
          const baseName = file.name
            .replace(/\.[^.]+$/, '')
            .replace(/[_-]+/g, ' ')
            .trim();
          if (baseName) setMatTitle(baseName);
        }
        setUploadProgress(100);
      } else {
        setUploadedFile(null);
        setUploadError('Upload did not return valid file metadata.');
      }
    } catch (err: unknown) {
      setUploadedFile(null);
      setUploadProgress(0);
      setUploadError(err instanceof Error ? err.message : 'File upload failed.');
    } finally {
      setIsUploadingFile(false);
      uploadAbortRef.current = null;
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemoveUploadedFile = async () => {
    if (uploadAbortRef.current) {
      uploadAbortRef.current.abort();
      uploadAbortRef.current = null;
    }
    const keyToDelete = uploadedFile?.storageKey;
    const copyKeyToDelete = matPdfCopy?.storageKey;
    setSelectedFileMeta(null);
    setUploadedFile(null);
    setMatPdfCopy(null);
    setUploadProgress(0);
    setUploadError(null);
    setIsUploadingFile(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (copyKeyToDelete) {
      apiClient.adminDeleteUploadedClarityFile(copyKeyToDelete).catch(() => {});
    }
    if (keyToDelete) {
      await apiClient.adminDeleteUploadedClarityFile(keyToDelete).catch(() => {});
    }
  };

  const handleCreateMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetCourseId = matCourseId || activeCourse?.id;
    if (!targetCourseId) {
      setErrorMsg('Please select a Clarity course before adding study materials.');
      return;
    }
    if (isUploadingFile || isUploadingPdfCopy) {
      setErrorMsg('Please wait until the file upload finishes before publishing.');
      return;
    }
    if (selectedFileMeta && !uploadedFile) {
      setErrorMsg('Resolve or remove the failed file selection before publishing.');
      return;
    }
    if (!uploadedFile && !matUrl.trim() && !matContent.trim()) {
      const spec = getMaterialTypeFormatSpec(matType);
      setErrorMsg(
        `Please upload a file (${spec.label}), enter an external resource URL, or add inline Markdown content.`
      );
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsPublishingMat(true);
    const pdfCopy =
      uploadedFile && canHavePdfCopy(matType, uploadedFile.fileFormat) ? matPdfCopy : null;
    try {
      const res = await apiClient.adminCreateClarityMaterial({
        courseId: targetCourseId,
        materialType: matType,
        title: matTitle.trim(),
        fileFormat: uploadedFile?.fileFormat || matFormat.trim() || 'PDF',
        storageKey: uploadedFile?.storageKey || null,
        originalFileName: uploadedFile?.originalFileName || null,
        mimeType: uploadedFile?.mimeType || null,
        fileSizeBytes: uploadedFile?.fileSizeBytes ?? null,
        uploadedAt: uploadedFile?.uploadedAt || null,
        contentBody: matContent.trim() || null,
        externalUrl: matUrl.trim() || null,
        isPublished: matIsPublished,
        previewStorageKey: pdfCopy?.storageKey ?? null,
        previewFileSizeBytes: pdfCopy?.fileSizeBytes ?? null,
      });
      if (res?.success) {
        setSuccessMsg(
          `Material "${res.material.title}" ${matIsPublished ? 'published' : 'saved as draft'}.`
        );
        setMatTitle('');
        setMatContent('');
        setMatUrl('');
        setSelectedFileMeta(null);
        setUploadedFile(null);
        setMatPdfCopy(null);
        setUploadProgress(0);
        setUploadError(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
        await loadAdminStreams();
      } else {
        setErrorMsg(res?.error || 'Could not add material.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to add material.');
    } finally {
      setIsPublishingMat(false);
    }
  };

  const handleLinkTool = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetCourseId = toolCourseId || activeCourse?.id;
    if (!targetCourseId) {
      setErrorMsg('Please select a Clarity course before linking an AI tool.');
      return;
    }

    const cleanName = toolNameInput.trim();
    const rawUrl = toolUrlInput.trim();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!cleanName) {
      setErrorMsg('Tool Name is required.');
      return;
    }
    const validUrl = validateHttpUrl(rawUrl);
    if (!validUrl) {
      setErrorMsg('Please enter a valid HTTP/HTTPS hyperlink URL (e.g., https://example.com).');
      return;
    }

    const targetCourseObj =
      selectedStream?.courses.find((c) => c.id === targetCourseId) || activeCourse;
    const normCmpUrl = validUrl.replace(/\/+$/, '').toLowerCase();
    const duplicate = (targetCourseObj?.aiToolLinks || []).some((existing) => {
      const existingName = String(existing.toolName || existing.tool?.name || '')
        .trim()
        .toLowerCase();
      const existingUrl = String(
        existing.toolUrl || existing.tool?.officialWebsite || existing.tool?.websiteUrl || ''
      )
        .trim()
        .replace(/\/+$/, '')
        .toLowerCase();
      return (
        existingName === cleanName.toLowerCase() ||
        (Boolean(existingUrl) && existingUrl === normCmpUrl)
      );
    });
    if (duplicate) {
      setErrorMsg(`Tool "${cleanName}" (or this URL) is already linked to this course.`);
      return;
    }

    setIsLinkingTool(true);
    try {
      const res = await apiClient.adminLinkCourseAiTool(targetCourseId, {
        toolName: cleanName,
        toolUrl: validUrl,
        usageNotes: toolNotesInput.trim(),
      });
      if (res?.success) {
        setSuccessMsg(`Linked "${cleanName}" to course.`);
        setToolNameInput('');
        setToolUrlInput('');
        setToolNotesInput('');
        await loadAdminStreams();
      } else {
        setErrorMsg(res?.error || 'Failed to link AI tool.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to link AI tool.');
    } finally {
      setIsLinkingTool(false);
    }
  };

  const handleSaveSingleMaterialEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSingleMaterial) return;
    if (editingSingleMaterial.isUploading || editingSingleMaterial.isUploadingPreview) {
      setErrorMsg('Please wait for replacement file upload to finish.');
      return;
    }
    // A PDF copy only makes sense next to a PPTX / DOCX / XLSX file
    const keepsPdfCopy = canHavePdfCopy(
      editingSingleMaterial.materialType,
      editingSingleMaterial.fileFormat
    );
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiClient.adminUpdateClarityMaterial(editingSingleMaterial.id, {
        title: editingSingleMaterial.title.trim(),
        materialType: editingSingleMaterial.materialType,
        description: editingSingleMaterial.description.trim(),
        externalUrl: editingSingleMaterial.externalUrl.trim() || null,
        contentBody: editingSingleMaterial.contentBody.trim() || null,
        isPublished: editingSingleMaterial.isPublished,
        storageKey: editingSingleMaterial.storageKey,
        originalFileName: editingSingleMaterial.originalFileName,
        fileFormat: editingSingleMaterial.fileFormat,
        mimeType: editingSingleMaterial.mimeType,
        fileSizeBytes: editingSingleMaterial.fileSizeBytes,
        previewStorageKey: keepsPdfCopy ? editingSingleMaterial.previewStorageKey : null,
        previewFileSizeBytes: keepsPdfCopy ? editingSingleMaterial.previewFileSizeBytes : null,
      });
      if (res?.success) {
        setSuccessMsg(`Updated study material "${res.material.title}".`);
        setEditingSingleMaterial(null);
        await loadAdminStreams();
      } else {
        setErrorMsg(res?.error || 'Failed to update material.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update material.');
    }
  };

  const handleSaveSingleToolEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSingleTool) return;
    const validUrl = validateHttpUrl(editingSingleTool.toolUrl);
    if (!editingSingleTool.toolName.trim() || !validUrl) {
      setErrorMsg('Provide a valid AI Tool Name and HTTP/HTTPS hyperlink URL.');
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiClient.adminUpdateCourseAiTool(
        editingSingleTool.courseId,
        editingSingleTool.linkId,
        {
          toolName: editingSingleTool.toolName.trim(),
          toolUrl: validUrl,
          usageNotes: editingSingleTool.usageNotes.trim(),
        }
      );
      if (res?.success) {
        setSuccessMsg(`Updated linked AI tool "${editingSingleTool.toolName.trim()}".`);
        setEditingSingleTool(null);
        await loadAdminStreams();
      } else {
        setErrorMsg(res?.error || 'Failed to update AI tool link.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update AI tool link.');
    }
  };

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
              color: 'var(--text-primary, #0f172a)',
            }}
          >
            Clarity Course Management
          </h2>
          <p
            style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-secondary, #64748b)' }}
          >
            Create complete Clarity Streams with multi-file Study Materials &amp; AI Tool links,
            manage publishing, and restore safely from the Permanent Recycle Bin.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <Button
            variant="primary"
            size="sm"
            onClick={openCreateWorkflow}
            icon={<Plus size={14} />}
          >
            Create New Stream
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={loadAdminStreams}
            icon={<RefreshCw size={14} />}
          >
            {loading ? 'Refreshing...' : 'Refresh'}
          </Button>
        </div>
      </div>

      {errorMsg && (
        <div
          style={{
            padding: '12px 14px',
            borderRadius: '10px',
            backgroundColor: 'var(--aiims-card-rose-bg, #fee2e2)',
            color: 'var(--aiims-card-rose-text, #991b1b)',
            fontSize: '13px',
            display: 'flex',
            gap: '8px',
            alignItems: 'center',
          }}
        >
          <AlertCircle size={16} /> <span>{errorMsg}</span>
        </div>
      )}
      {successMsg && (
        <div
          style={{
            padding: '12px 14px',
            borderRadius: '10px',
            backgroundColor: 'var(--aiims-card-mint-bg, #dcfce7)',
            color: 'var(--aiims-card-mint-text, #166534)',
            fontSize: '13px',
            display: 'flex',
            gap: '8px',
            alignItems: 'center',
          }}
        >
          <CheckCircle2 size={16} /> <span>{successMsg}</span>
        </div>
      )}

      {/* Full Integrated Create / Edit Stream Workflow */}
      {workflowMode && (
        <Surface variant="bordered" radius="lg" padding="lg">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '10px',
                borderBottom: '1px solid var(--border-color, #e2e8f0)',
                paddingBottom: '12px',
              }}
            >
              <div>
                <Badge variant="sky" size="sm">
                  {workflowMode === 'create' ? 'New Stream Session' : 'Editing Existing Stream'}
                </Badge>
                <h3 style={{ margin: '6px 0 0', fontSize: '18px', fontWeight: 800 }}>
                  {workflowMode === 'create'
                    ? 'Create Complete Clarity Stream Workflow'
                    : `Edit Stream: ${wfTitle || wfSlug}`}
                </h3>
              </div>
              <Button variant="secondary" size="sm" onClick={closeWorkflow} icon={<X size={14} />}>
                Close
              </Button>
            </div>

            {/* Section 1: Stream Details */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div
                style={{
                  fontSize: '14px',
                  fontWeight: 800,
                  display: 'flex',
                  gap: '6px',
                  alignItems: 'center',
                }}
              >
                <Layers size={15} /> 1. Stream Details
              </div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                  gap: '12px',
                }}
              >
                <div>
                  <label
                    htmlFor="admin-clarity-courses-view-field-1"
                    style={{
                      fontSize: '12px',
                      fontWeight: 700,
                      display: 'block',
                      marginBottom: '4px',
                    }}
                  >
                    Stream Name *
                  </label>
                  <input
                    id="admin-clarity-courses-view-field-1"
                    required
                    placeholder="e.g., Generative AI Engineering"
                    value={wfTitle}
                    onChange={(e) => {
                      const nextTitle = e.target.value;
                      setWfTitle(nextTitle);
                      if (workflowMode === 'create' && !wfSlugTouched) {
                        setWfSlug(slugifyStreamTitle(nextTitle));
                      }
                    }}
                    style={fieldStyle}
                  />
                </div>
                <div>
                  <label
                    htmlFor="admin-clarity-courses-view-field-2"
                    style={{
                      fontSize: '12px',
                      fontWeight: 700,
                      display: 'block',
                      marginBottom: '4px',
                    }}
                  >
                    Stream Slug *
                  </label>
                  <input
                    id="admin-clarity-courses-view-field-2"
                    required
                    placeholder="e.g., generative-ai-engineering"
                    value={wfSlug}
                    onChange={(e) => {
                      setWfSlugTouched(true);
                      // A hyphen at the end may still be followed by a word, so it is trimmed on blur
                      setWfSlug(
                        e.target.value
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, '-')
                          .replace(/^-/, '')
                      );
                    }}
                    onBlur={() => setWfSlug((current) => slugifyStreamTitle(current))}
                    style={fieldStyle}
                  />
                  {wfSlug.trim().length > 0 && (
                    <div
                      style={{
                        marginTop: '4px',
                        fontSize: '11.5px',
                        color: slugCheckState.checking
                          ? 'var(--aiims-text-muted, #64748b)'
                          : slugCheckState.available
                            ? 'var(--aiims-card-mint-text, #15803d)'
                            : 'var(--aiims-token-coral-accent, #dc2626)',
                      }}
                    >
                      {slugCheckState.checking
                        ? 'Checking slug availability...'
                        : slugCheckState.available
                          ? 'Slug is valid & unique'
                          : slugCheckState.reason || 'Slug is unavailable'}
                    </div>
                  )}
                </div>
                <div>
                  <label
                    htmlFor="admin-clarity-courses-view-field-3"
                    style={{
                      fontSize: '12px',
                      fontWeight: 700,
                      display: 'block',
                      marginBottom: '4px',
                    }}
                  >
                    Category / Domain *
                  </label>
                  <input
                    id="admin-clarity-courses-view-field-3"
                    required
                    placeholder="e.g., AI Engineering, Prompt Design"
                    value={wfCategory}
                    onChange={(e) => setWfCategory(e.target.value)}
                    style={fieldStyle}
                  />
                </div>
                <div>
                  <label
                    htmlFor="admin-clarity-courses-view-field-4"
                    style={{
                      fontSize: '12px',
                      fontWeight: 700,
                      display: 'block',
                      marginBottom: '4px',
                    }}
                  >
                    Estimated Hours
                  </label>
                  <input
                    id="admin-clarity-courses-view-field-4"
                    type="number"
                    min={1}
                    max={200}
                    value={wfEstimatedHours}
                    onChange={(e) => setWfEstimatedHours(Math.max(1, Number(e.target.value) || 4))}
                    style={fieldStyle}
                  />
                </div>
              </div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                  gap: '12px',
                }}
              >
                <div>
                  <label
                    htmlFor="admin-clarity-courses-view-field-5"
                    style={{
                      fontSize: '12px',
                      fontWeight: 700,
                      display: 'block',
                      marginBottom: '4px',
                    }}
                  >
                    Tagline
                  </label>
                  <input
                    id="admin-clarity-courses-view-field-5"
                    placeholder="Concise subtitle shown on catalog card"
                    value={wfTagline}
                    onChange={(e) => setWfTagline(e.target.value)}
                    style={fieldStyle}
                  />
                </div>
                <div>
                  <label
                    htmlFor="admin-clarity-courses-view-field-6"
                    style={{
                      fontSize: '12px',
                      fontWeight: 700,
                      display: 'block',
                      marginBottom: '4px',
                    }}
                  >
                    Description
                  </label>
                  <textarea
                    id="admin-clarity-courses-view-field-6"
                    rows={2}
                    placeholder="Detailed learning outcomes and overview for students"
                    value={wfDescription}
                    onChange={(e) => setWfDescription(e.target.value)}
                    style={fieldStyle}
                  />
                </div>
              </div>
            </div>

            {/* Section 2: Add Study Materials (Optional, Multiple Supported) */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
                borderTop: '1px solid var(--border-color, #e2e8f0)',
                paddingTop: '16px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '8px',
                }}
              >
                <div>
                  <div
                    style={{
                      fontSize: '14px',
                      fontWeight: 800,
                      display: 'flex',
                      gap: '6px',
                      alignItems: 'center',
                    }}
                  >
                    <BookOpen size={15} /> 2. Study Materials (Optional · {wfMaterials.length})
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary, #64748b)' }}>
                    Upload multiple PDF, DOC, DOCX, PPT, or PPTX documents now, or leave empty and
                    add later.
                  </div>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setWfMaterials((prev) => [...prev, createEmptyWorkflowMaterial()])}
                  icon={<Plus size={14} />}
                >
                  Add Study Material
                </Button>
              </div>

              {wfMaterials.length === 0 ? (
                <div
                  style={{
                    padding: '14px',
                    borderRadius: '10px',
                    border: '1px dashed var(--border-color, #cbd5e1)',
                    fontSize: '12.5px',
                    color: 'var(--text-secondary, #64748b)',
                    textAlign: 'center',
                  }}
                >
                  No study materials added yet. Study materials are optional to publish this stream.
                </div>
              ) : (
                wfMaterials.map((mat, idx) => (
                  <div
                    key={mat.localKey}
                    style={{
                      padding: '14px',
                      borderRadius: '10px',
                      border: '1px solid var(--border-color, #e2e8f0)',
                      backgroundColor: 'var(--surface-secondary, #f8fafc)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '10px',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <strong style={{ fontSize: '13px' }}>Study Material #{idx + 1}</strong>
                      <button
                        type="button"
                        onClick={() => {
                          if (mat.previewObjectUrl) URL.revokeObjectURL(mat.previewObjectUrl);
                          setWfMaterials((prev) =>
                            prev.filter((item) => item.localKey !== mat.localKey)
                          );
                        }}
                        style={{
                          border: 'none',
                          background: 'none',
                          color: 'var(--aiims-token-coral-accent, #dc2626)',
                          fontSize: '12px',
                          fontWeight: 600,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                        }}
                      >
                        <Trash2 size={13} /> Remove Material
                      </button>
                    </div>

                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                        gap: '10px',
                      }}
                    >
                      <input
                        aria-label="Material Title *"
                        placeholder="Material Title *"
                        value={mat.title}
                        onChange={(e) =>
                          setWfMaterials((prev) =>
                            prev.map((item) =>
                              item.localKey === mat.localKey
                                ? { ...item, title: e.target.value }
                                : item
                            )
                          )
                        }
                        style={fieldStyle}
                      />
                      <select
                        aria-label="Material type"
                        value={mat.materialType}
                        onChange={(e) =>
                          setWfMaterials((prev) =>
                            prev.map((item) =>
                              item.localKey === mat.localKey
                                ? {
                                    ...item,
                                    materialType: e.target
                                      .value as DraftWorkflowMaterial['materialType'],
                                  }
                                : item
                            )
                          )
                        }
                        style={fieldStyle}
                      >
                        <option value="PDF">PDF Document</option>
                        <option value="PPT">PowerPoint (PPT / PPTX)</option>
                        <option value="DOC">Word Document (DOC / DOCX)</option>
                        <option value="NOTES">Reading Notes</option>
                        <option value="SUMMARY">Summary</option>
                        <option value="LINK">External Resource</option>
                        <option value="VIDEO">Video Session</option>
                      </select>
                    </div>

                    {/* Per-Material Drag/Browse Upload Box */}
                    <div
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        const dropped = e.dataTransfer.files?.[0];
                        if (dropped) void handleWorkflowMaterialFile(mat.localKey, dropped);
                      }}
                      style={{
                        padding: '12px',
                        borderRadius: '8px',
                        border: '1px dashed var(--border-color, #94a3b8)',
                        backgroundColor: 'var(--surface-primary, #ffffff)',
                        display: 'flex',
                        flexWrap: 'wrap',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '10px',
                      }}
                    >
                      <div style={{ fontSize: '12.5px', minWidth: '200px', flex: 1 }}>
                        {mat.isUploading ? (
                          <div>
                            Uploading document... <strong>{mat.uploadProgress}%</strong>
                            <div
                              style={{
                                height: '6px',
                                backgroundColor: 'var(--aiims-border-card, #e2e8f0)',
                                borderRadius: '999px',
                                overflow: 'hidden',
                                marginTop: '4px',
                              }}
                            >
                              <div
                                style={{
                                  width: `${mat.uploadProgress}%`,
                                  height: '100%',
                                  backgroundColor: '#2563eb',
                                }}
                              />
                            </div>
                          </div>
                        ) : mat.storageKey ? (
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              flexWrap: 'wrap',
                            }}
                          >
                            <CheckCircle2
                              size={14}
                              style={{ color: 'var(--aiims-token-mint-accent, #16a34a)' }}
                            />
                            <strong>
                              {mat.originalFileName || `${mat.title}.${mat.fileFormat}`}
                            </strong>
                            <span style={{ color: 'var(--aiims-text-muted, #64748b)' }}>
                              ({mat.fileFormat} · {formatFileSize(mat.fileSizeBytes)})
                            </span>
                            {(mat.previewObjectUrl || (mat.id && mat.fileUrl)) && (
                              <a
                                href={
                                  mat.previewObjectUrl ||
                                  apiClient.getClarityMaterialFileUrl(
                                    mat.id!,
                                    mat.fileFormat !== 'PDF'
                                  )
                                }
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{
                                  color: 'var(--aiims-token-sky-accent, #2563eb)',
                                  fontWeight: 600,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  textDecoration: 'none',
                                }}
                              >
                                <Eye size={13} /> Preview File
                              </a>
                            )}
                          </div>
                        ) : (
                          <span style={{ color: 'var(--aiims-text-muted, #64748b)' }}>
                            Drag and drop {getMaterialTypeFormatSpec(mat.materialType).label} here
                            or Browse Files (max {maxUploadMb} MB)
                          </span>
                        )}
                        {mat.uploadError && (
                          <div
                            style={{
                              color: 'var(--aiims-token-coral-accent, #dc2626)',
                              fontSize: '12px',
                              marginTop: '4px',
                            }}
                          >
                            {mat.uploadError}
                          </div>
                        )}
                      </div>

                      <label
                        style={{
                          padding: '6px 12px',
                          borderRadius: '8px',
                          border: '1px solid var(--aiims-input-border, #cbd5e1)',
                          fontSize: '12px',
                          fontWeight: 700,
                          cursor: 'pointer',
                          backgroundColor: 'var(--surface-secondary, #f8fafc)',
                        }}
                      >
                        {mat.storageKey ? 'Replace File' : 'Upload File'}
                        <input
                          type="file"
                          accept={getMaterialTypeFormatSpec(mat.materialType).accept}
                          style={{ display: 'none' }}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void handleWorkflowMaterialFile(mat.localKey, f);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>

                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                        gap: '10px',
                      }}
                    >
                      <input
                        aria-label="Optional External Resource URL (https://...)"
                        placeholder="Optional External Resource URL (https://...)"
                        value={mat.externalUrl}
                        onChange={(e) =>
                          setWfMaterials((prev) =>
                            prev.map((item) =>
                              item.localKey === mat.localKey
                                ? { ...item, externalUrl: e.target.value }
                                : item
                            )
                          )
                        }
                        style={fieldStyle}
                      />
                      <textarea
                        aria-label="Optional Description / Markdown Summary"
                        rows={2}
                        placeholder="Optional Description / Markdown Summary"
                        value={mat.contentBody || mat.description}
                        onChange={(e) =>
                          setWfMaterials((prev) =>
                            prev.map((item) =>
                              item.localKey === mat.localKey
                                ? {
                                    ...item,
                                    contentBody: e.target.value,
                                    description: e.target.value.slice(0, 300),
                                  }
                                : item
                            )
                          )
                        }
                        style={fieldStyle}
                      />
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Section 3: Link AI Tools (Optional, Multiple Supported) */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
                borderTop: '1px solid var(--border-color, #e2e8f0)',
                paddingTop: '16px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '8px',
                }}
              >
                <div>
                  <div
                    style={{
                      fontSize: '14px',
                      fontWeight: 800,
                      display: 'flex',
                      gap: '6px',
                      alignItems: 'center',
                    }}
                  >
                    <Wrench size={15} /> 3. Link AI Tools (Optional · {wfAiTools.length})
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary, #64748b)' }}>
                    Add external AI tools with verified HTTPS links. No hardcoded tools are injected
                    automatically.
                  </div>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setWfAiTools((prev) => [...prev, createEmptyWorkflowTool()])}
                  icon={<Plus size={14} />}
                >
                  Add AI Tool
                </Button>
              </div>

              {wfAiTools.length === 0 ? (
                <div
                  style={{
                    padding: '14px',
                    borderRadius: '10px',
                    border: '1px dashed var(--border-color, #cbd5e1)',
                    fontSize: '12.5px',
                    color: 'var(--text-secondary, #64748b)',
                    textAlign: 'center',
                  }}
                >
                  No AI tools added yet. AI tools are optional to publish this stream.
                </div>
              ) : (
                wfAiTools.map((tool, idx) => {
                  const isUrlValid = !tool.toolUrl.trim() || Boolean(validateHttpUrl(tool.toolUrl));
                  return (
                    <div
                      key={tool.localKey}
                      style={{
                        padding: '12px',
                        borderRadius: '10px',
                        border: '1px solid var(--border-color, #e2e8f0)',
                        backgroundColor: 'var(--surface-secondary, #f8fafc)',
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
                        gap: '10px',
                        alignItems: 'start',
                      }}
                    >
                      <div>
                        <input
                          aria-label={`Tool Name #${idx + 1} (e.g., ChatGPT) *`}
                          placeholder={`Tool Name #${idx + 1} (e.g., ChatGPT) *`}
                          value={tool.toolName}
                          onChange={(e) =>
                            setWfAiTools((prev) =>
                              prev.map((item) =>
                                item.localKey === tool.localKey
                                  ? { ...item, toolName: e.target.value }
                                  : item
                              )
                            )
                          }
                          style={fieldStyle}
                        />
                      </div>
                      <div>
                        <input
                          aria-label="https://example.com *"
                          type="url"
                          placeholder="https://example.com *"
                          value={tool.toolUrl}
                          onChange={(e) =>
                            setWfAiTools((prev) =>
                              prev.map((item) =>
                                item.localKey === tool.localKey
                                  ? { ...item, toolUrl: e.target.value }
                                  : item
                              )
                            )
                          }
                          style={{
                            ...fieldStyle,
                            borderColor: isUrlValid ? undefined : '#dc2626',
                          }}
                        />
                        {!isUrlValid && (
                          <div
                            style={{
                              color: 'var(--aiims-token-coral-accent, #dc2626)',
                              fontSize: '11px',
                              marginTop: '3px',
                            }}
                          >
                            Enter a valid http:// or https:// URL.
                          </div>
                        )}
                      </div>
                      <input
                        aria-label="Purpose or notes (optional)"
                        placeholder="Optional Purpose / Notes"
                        value={tool.usageNotes}
                        onChange={(e) =>
                          setWfAiTools((prev) =>
                            prev.map((item) =>
                              item.localKey === tool.localKey
                                ? { ...item, usageNotes: e.target.value }
                                : item
                            )
                          )
                        }
                        style={fieldStyle}
                      />
                      <div
                        style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: '4px' }}
                      >
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            setWfAiTools((prev) =>
                              prev.filter((item) => item.localKey !== tool.localKey)
                            )
                          }
                          icon={<Trash2 size={13} />}
                        >
                          Remove
                        </Button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Bottom Workflow Validation Summary + Action Buttons */}
            {workflowIssues.length > 0 && (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(245, 158, 11, 0.12)',
                  border: '1px solid rgba(245, 158, 11, 0.35)',
                  fontSize: '12.5px',
                  color: 'var(--text-primary, #78350f)',
                }}
              >
                <strong>Complete required fields before saving or publishing:</strong>{' '}
                {workflowIssues[0]}
              </div>
            )}

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '10px',
                borderTop: '1px solid var(--border-color, #e2e8f0)',
                paddingTop: '14px',
              }}
            >
              <Button type="button" variant="secondary" size="sm" onClick={closeWorkflow}>
                Cancel
              </Button>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={!canSubmitWorkflow}
                  onClick={() => handleSubmitWorkflow(false)}
                  icon={<Save size={14} />}
                >
                  Save as Draft
                </Button>
                <Button
                  type="button"
                  variant="sky"
                  size="sm"
                  onClick={() => setShowPreviewModal(true)}
                  icon={<Eye size={14} />}
                >
                  Preview Stream
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={!canSubmitWorkflow}
                  onClick={() => handleSubmitWorkflow(true)}
                  icon={<Send size={14} />}
                >
                  {isSavingWorkflow ? 'Publishing...' : 'Publish Stream'}
                </Button>
              </div>
            </div>
          </div>
        </Surface>
      )}

      {/* Stream Selector Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
          gap: '12px',
        }}
      >
        {streams.map((s) => {
          const isSelected = s.id === selectedStream?.id;
          const totalQ = s.courses.reduce(
            (sum, c) => sum + c.levels.reduce((ls, l) => ls + l.questionLinks.length, 0),
            0
          );
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setSelectedStreamId(s.id);
                if (s.courses[0]) {
                  setMatCourseId(s.courses[0].id);
                  setToolCourseId(s.courses[0].id);
                }
              }}
              style={{
                textAlign: 'left',
                padding: '14px',
                borderRadius: '12px',
                border: isSelected ? '2px solid #2563eb' : '1px solid var(--border-color, #e2e8f0)',
                backgroundColor: 'var(--surface-primary, #ffffff)',
                cursor: 'pointer',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <strong style={{ fontSize: '15px', color: 'var(--text-primary, #0f172a)' }}>
                  {s.title}
                </strong>
                {/* A published stream with no course is not shown to students (BUG-026) */}
                <Badge
                  variant={
                    s.isPublished ? (s.courses.length === 0 ? 'warning' : 'success') : 'neutral'
                  }
                  size="sm"
                >
                  {s.isPublished
                    ? s.courses.length === 0
                      ? 'Published · hidden (no courses)'
                      : 'Published'
                    : 'Draft'}
                </Badge>
              </div>
              <div
                style={{
                  fontSize: '12px',
                  color: 'var(--text-secondary, #64748b)',
                  marginTop: '6px',
                }}
              >
                {s.category} · {s.courses.length} course(s) · {totalQ} mapped questions
              </div>
            </button>
          );
        })}
      </div>

      {/* Selected Stream Details */}
      {selectedStream && (
        <Surface variant="bordered" radius="lg" padding="md">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                flexWrap: 'wrap',
                gap: '12px',
              }}
            >
              <div>
                <div
                  style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}
                >
                  <Badge variant="sky" size="sm">
                    {selectedStream.category}
                  </Badge>
                  <Badge variant={selectedStream.isPublished ? 'success' : 'neutral'} size="sm">
                    {selectedStream.isPublished ? 'Published on Student Portal' : 'Draft (Hidden)'}
                  </Badge>
                  <span style={{ fontSize: '12px', color: 'var(--aiims-text-muted, #64748b)' }}>
                    slug: <code>{selectedStream.slug}</code>
                  </span>
                </div>
                <h3 style={{ margin: '6px 0 2px', fontSize: '19px', fontWeight: 800 }}>
                  {selectedStream.title}
                </h3>
                {selectedStream.tagline && (
                  <p
                    style={{
                      margin: '2px 0 0',
                      fontSize: '13px',
                      color: 'var(--aiims-text-muted, #64748b)',
                    }}
                  >
                    {selectedStream.tagline}
                  </p>
                )}
              </div>

              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => openEditWorkflow(selectedStream)}
                  icon={<Edit3 size={13} />}
                >
                  Edit Stream
                </Button>
                <Button
                  type="button"
                  variant="sky"
                  size="sm"
                  onClick={() => handleToggleStreamPublish(selectedStream)}
                  icon={<Send size={13} />}
                >
                  {selectedStream.isPublished ? 'Unpublish Stream' : 'Publish Stream'}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setConfirmDeleteStream(selectedStream)}
                  icon={<Trash2 size={13} />}
                >
                  Move to Recycle Bin
                </Button>
              </div>
            </div>

            {!activeCourse ? (
              <div
                style={{
                  padding: '14px',
                  borderRadius: '10px',
                  border: '1px dashed var(--border-color, #cbd5e1)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '10px',
                  fontSize: '13px',
                }}
              >
                <span>
                  This stream has no primary course track yet. Click{' '}
                  <strong>Initialize Course Track</strong> or <strong>Edit Stream</strong> to set up
                  its default course &amp; levels.
                </span>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={async () => {
                    setErrorMsg(null);
                    setSuccessMsg(null);
                    try {
                      const res = await apiClient.adminSaveCompleteClarityStream({
                        streamId: selectedStream.id,
                        slug: selectedStream.slug,
                        title: selectedStream.title,
                        tagline: selectedStream.tagline,
                        description: selectedStream.description,
                        category: selectedStream.category,
                        isPublished: selectedStream.isPublished,
                      });
                      if (res?.success) {
                        setSuccessMsg(
                          `Initialized course track and 3 levels for "${selectedStream.title}".`
                        );
                        await loadAdminStreams();
                      } else {
                        setErrorMsg(res?.error || 'Could not initialize course track.');
                      }
                    } catch (err: unknown) {
                      setErrorMsg(
                        err instanceof Error ? err.message : 'Failed to initialize course track.'
                      );
                    }
                  }}
                >
                  Initialize Course Track
                </Button>
              </div>
            ) : (
              <>
                <div style={{ fontSize: '12.5px', color: 'var(--text-secondary, #64748b)' }}>
                  {pluralize(activeCourse.materials.length, 'material')} ·{' '}
                  {pluralize(activeCourse.aiToolLinks.length, 'AI tool')} ·{' '}
                  {pluralize(activeCourse.quizzes.length, 'quiz', 'quizzes')} ·{' '}
                  {pluralize(activeCourse.assignments.length, 'assignment')}
                </div>

                {/* Level Question Counts & Scoped Level Question Management */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                    gap: '10px',
                  }}
                >
                  {activeCourse.levels.map((lvl) => (
                    <div
                      key={lvl.id}
                      style={{
                        padding: '12px',
                        borderRadius: '10px',
                        border: '1px solid var(--border-color, #e2e8f0)',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        gap: '8px',
                      }}
                    >
                      <div>
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '8px',
                          }}
                        >
                          <div style={{ fontWeight: 700, fontSize: '13.5px' }}>{lvl.title}</div>
                          <Badge
                            variant={lvl.questionLinks.length > 0 ? 'sky' : 'neutral'}
                            size="sm"
                          >
                            {lvl.difficulty}
                          </Badge>
                        </div>
                        <div
                          style={{
                            fontSize: '12px',
                            color: 'var(--text-secondary, #64748b)',
                            marginTop: '2px',
                          }}
                        >
                          {lvl.questionLinks.length} linked question
                          {lvl.questionLinks.length === 1 ? '' : 's'}
                        </div>
                        {lvl.questionLinks.length > 0 ? (
                          <div
                            style={{
                              marginTop: '6px',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '3px',
                              fontSize: '11.5px',
                              color: 'var(--text-secondary, #475569)',
                            }}
                          >
                            {(expandedLevelIds.includes(lvl.id)
                              ? lvl.questionLinks
                              : lvl.questionLinks.slice(0, 3)
                            ).map((link) => (
                              <div
                                key={link.questionId}
                                title={link.question.title}
                                style={{
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                }}
                              >
                                • [{link.question.questionType || 'PROMPT'} · {link.question.status}
                                ] {link.question.title}
                              </div>
                            ))}
                            {lvl.questionLinks.length > 3 && (
                              <button
                                type="button"
                                aria-expanded={expandedLevelIds.includes(lvl.id)}
                                onClick={() =>
                                  setExpandedLevelIds((current) =>
                                    current.includes(lvl.id)
                                      ? current.filter((id) => id !== lvl.id)
                                      : [...current, lvl.id]
                                  )
                                }
                                style={{
                                  alignSelf: 'flex-start',
                                  padding: '4px 0',
                                  border: 'none',
                                  background: 'none',
                                  fontSize: '11.5px',
                                  fontWeight: 700,
                                  textDecoration: 'underline',
                                  color: 'var(--aiims-token-sky-accent, #2563eb)',
                                  cursor: 'pointer',
                                }}
                              >
                                {expandedLevelIds.includes(lvl.id)
                                  ? 'Show fewer'
                                  : `+${lvl.questionLinks.length - 3} more in ${lvl.title}`}
                              </button>
                            )}
                          </div>
                        ) : (
                          <div
                            style={{
                              marginTop: '6px',
                              fontSize: '11.5px',
                              color: 'var(--text-secondary, #64748b)',
                            }}
                          >
                            No questions mapped yet.
                          </div>
                        )}
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        icon={<Plus size={13} />}
                        onClick={() => setActiveQuestionLevelId(lvl.id)}
                      >
                        {lvl.title} / {lvl.difficulty} — Add Questions
                      </Button>
                    </div>
                  ))}
                </div>

                {/* Materials + Linked AI Tools */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
                    gap: '14px',
                  }}
                >
                  <div>
                    <div
                      style={{
                        fontSize: '13px',
                        fontWeight: 700,
                        marginBottom: '8px',
                        display: 'flex',
                        gap: '6px',
                        alignItems: 'center',
                      }}
                    >
                      <FileText size={15} /> Study Materials ({activeCourse.materials.length})
                    </div>
                    {activeCourse.materials.map((m) => (
                      <div
                        key={m.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '10px',
                          padding: '8px 10px',
                          borderRadius: '8px',
                          border: '1px solid var(--border-color, #e2e8f0)',
                          marginBottom: '6px',
                          fontSize: '12.5px',
                        }}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '6px',
                              flexWrap: 'wrap',
                            }}
                          >
                            <span style={{ fontWeight: 600 }}>
                              [{m.materialType}] {m.title}
                            </span>
                            <Badge
                              variant={m.isPublished === false ? 'neutral' : 'success'}
                              size="sm"
                            >
                              {m.isPublished === false ? 'Draft' : 'Published'}
                            </Badge>
                          </div>
                          {m.originalFileName && (
                            <div
                              style={{
                                fontSize: '11.5px',
                                color: 'var(--text-secondary, #64748b)',
                                marginTop: '2px',
                                wordBreak: 'break-word',
                              }}
                            >
                              {m.originalFileName} ({m.fileFormat} ·{' '}
                              {formatFileSize(m.fileSizeBytes)})
                            </div>
                          )}
                        </div>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            flexShrink: 0,
                          }}
                        >
                          {m.fileUrl && (
                            <a
                              href={apiClient.getClarityMaterialFileUrl(
                                m.id,
                                m.fileFormat !== 'PDF'
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={m.fileFormat === 'PDF' ? 'Preview PDF' : 'Download File'}
                              style={{
                                color: 'var(--aiims-token-sky-accent, #2563eb)',
                                display: 'inline-flex',
                                alignItems: 'center',
                              }}
                            >
                              {m.fileFormat === 'PDF' ? (
                                <ExternalLink size={14} />
                              ) : (
                                <Download size={14} />
                              )}
                            </a>
                          )}
                          <button
                            type="button"
                            title="Edit or replace document"
                            onClick={() =>
                              setEditingSingleMaterial({
                                id: m.id,
                                title: m.title,
                                materialType:
                                  (m.materialType as
                                    | 'PDF'
                                    | 'PPT'
                                    | 'DOC'
                                    | 'VIDEO'
                                    | 'NOTES'
                                    | 'SUMMARY'
                                    | 'LINK') || 'PDF',
                                description: m.description || '',
                                externalUrl: m.externalUrl || '',
                                contentBody: m.contentBody || '',
                                isPublished: m.isPublished !== false,
                                storageKey: m.storageKey || null,
                                originalFileName: m.originalFileName || null,
                                fileFormat: m.fileFormat || 'PDF',
                                mimeType: m.mimeType || null,
                                fileSizeBytes: m.fileSizeBytes ?? null,
                                isUploading: false,
                                uploadProgress: 0,
                                uploadError: null,
                                previewStorageKey: m.previewStorageKey || null,
                                previewFileSizeBytes: m.previewFileSizeBytes ?? null,
                                previewNew: null,
                                isUploadingPreview: false,
                              })
                            }
                            style={{
                              border: 'none',
                              background: 'none',
                              color: 'var(--aiims-token-sky-accent, #2563eb)',
                              cursor: 'pointer',
                            }}
                          >
                            <Edit3 size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              setErrorMsg(null);
                              setSuccessMsg(null);
                              try {
                                const res = await apiClient.adminUpdateClarityMaterial(m.id, {
                                  isPublished: m.isPublished === false,
                                });
                                if (res?.success) {
                                  setSuccessMsg(
                                    `Material "${m.title}" ${m.isPublished === false ? 'published' : 'moved to draft'}.`
                                  );
                                  await loadAdminStreams();
                                } else {
                                  setErrorMsg(res?.error || 'Failed to update material status.');
                                }
                              } catch (err: unknown) {
                                setErrorMsg(
                                  err instanceof Error
                                    ? err.message
                                    : 'Failed to update material status.'
                                );
                              }
                            }}
                            style={{
                              border: '1px solid var(--border-color, #cbd5e1)',
                              borderRadius: '6px',
                              padding: '2px 7px',
                              background: 'transparent',
                              fontSize: '11px',
                              fontWeight: 600,
                              color: 'var(--text-primary, #334155)',
                              cursor: 'pointer',
                            }}
                          >
                            {m.isPublished === false ? 'Publish' : 'Unpublish'}
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${m.title}`}
                            title="Move to Recycle Bin"
                            onClick={async () => {
                              setErrorMsg(null);
                              setSuccessMsg(null);
                              try {
                                const res = await apiClient.adminDeleteClarityMaterial(m.id);
                                if (res?.success) {
                                  setSuccessMsg(`Material "${m.title}" moved to Recycle Bin.`);
                                  await loadAdminStreams();
                                } else {
                                  setErrorMsg(res?.error || 'Failed to delete material.');
                                }
                              } catch (err: unknown) {
                                setErrorMsg(
                                  err instanceof Error
                                    ? err.message
                                    : 'Failed to move material to Recycle Bin.'
                                );
                              }
                            }}
                            style={{
                              border: 'none',
                              background: 'none',
                              color: 'var(--aiims-token-coral-accent, #dc2626)',
                              cursor: 'pointer',
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div>
                    <div
                      style={{
                        fontSize: '13px',
                        fontWeight: 700,
                        marginBottom: '8px',
                        display: 'flex',
                        gap: '6px',
                        alignItems: 'center',
                      }}
                    >
                      <Wrench size={15} /> Linked AI Tools ({activeCourse.aiToolLinks.length})
                    </div>
                    {activeCourse.aiToolLinks.map((t) => {
                      const displayName = t.toolName || t.tool?.name || 'AI Tool';
                      const rawHref =
                        t.toolUrl || t.tool?.officialWebsite || t.tool?.websiteUrl || '';
                      const safeHref = validateHttpUrl(rawHref);
                      const unlinkKey = t.id || t.toolId || '';
                      return (
                        <div
                          key={t.id || unlinkKey}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '8px',
                            padding: '8px 10px',
                            borderRadius: '8px',
                            border: '1px solid var(--border-color, #e2e8f0)',
                            marginBottom: '6px',
                            fontSize: '12.5px',
                          }}
                        >
                          <div style={{ minWidth: 0, flex: 1 }}>
                            {safeHref ? (
                              <a
                                href={safeHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{
                                  color: 'var(--aiims-token-sky-accent, #2563eb)',
                                  fontWeight: 700,
                                  textDecoration: 'none',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  wordBreak: 'break-word',
                                }}
                              >
                                <span>{displayName}</span>
                                <ExternalLink size={12} style={{ flexShrink: 0 }} />
                              </a>
                            ) : (
                              <span style={{ fontWeight: 600 }}>{displayName}</span>
                            )}
                            <div
                              style={{
                                fontSize: '11.5px',
                                color: 'var(--aiims-text-muted, #64748b)',
                                marginTop: '2px',
                              }}
                            >
                              {t.usageNotes ||
                                t.tool?.shortDescription ||
                                t.tool?.description ||
                                'No usage notes yet. Use Edit to describe how learners should use this tool.'}
                            </div>
                          </div>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              flexShrink: 0,
                            }}
                          >
                            <button
                              aria-label="Edit AI tool name or URL"
                              type="button"
                              title="Edit AI tool name or URL"
                              onClick={() =>
                                setEditingSingleTool({
                                  courseId: activeCourse.id,
                                  linkId: t.id,
                                  toolName: displayName,
                                  toolUrl: rawHref,
                                  usageNotes: t.usageNotes || '',
                                })
                              }
                              style={{
                                border: 'none',
                                background: 'none',
                                color: 'var(--aiims-token-sky-accent, #2563eb)',
                                cursor: 'pointer',
                              }}
                            >
                              <Edit3 size={14} />
                            </button>
                            <button
                              type="button"
                              aria-label={`Remove ${displayName}`}
                              title="Move to Recycle Bin"
                              onClick={async () => {
                                setErrorMsg(null);
                                setSuccessMsg(null);
                                try {
                                  const res = await apiClient.adminUnlinkCourseAiTool(
                                    activeCourse.id,
                                    unlinkKey
                                  );
                                  if (res?.success) {
                                    setSuccessMsg(`AI Tool "${displayName}" moved to Recycle Bin.`);
                                    await loadAdminStreams();
                                  } else {
                                    setErrorMsg(res?.error || 'Failed to unlink AI tool.');
                                  }
                                } catch (err: unknown) {
                                  setErrorMsg(
                                    err instanceof Error
                                      ? err.message
                                      : 'Failed to move AI tool to Recycle Bin.'
                                  );
                                }
                              }}
                              style={{
                                border: 'none',
                                background: 'none',
                                color: 'var(--aiims-token-coral-accent, #dc2626)',
                                cursor: 'pointer',
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Assignments Soft-Delete Protection */}
                {activeCourse.assignments.length > 0 && (
                  <div>
                    <div
                      style={{
                        fontSize: '13px',
                        fontWeight: 700,
                        marginBottom: '8px',
                        display: 'flex',
                        gap: '6px',
                        alignItems: 'center',
                      }}
                    >
                      <ClipboardList size={15} /> Course Assignments (
                      {activeCourse.assignments.length})
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                      {activeCourse.assignments.map((asg) => (
                        <div
                          key={asg.id}
                          style={{
                            padding: '6px 10px',
                            borderRadius: '8px',
                            border: '1px solid var(--border-color, #e2e8f0)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '8px',
                            fontSize: '12.5px',
                          }}
                        >
                          <span>
                            {asg.title} ({asg.maxScore} pts)
                          </span>
                          <button
                            type="button"
                            title="Move assignment to Recycle Bin"
                            onClick={async () => {
                              setErrorMsg(null);
                              setSuccessMsg(null);
                              try {
                                const res = await apiClient.adminDeleteClarityAssignment(asg.id);
                                if (res?.success) {
                                  setSuccessMsg(`Assignment "${asg.title}" moved to Recycle Bin.`);
                                  await loadAdminStreams();
                                } else {
                                  setErrorMsg(res?.error || 'Failed to move assignment.');
                                }
                              } catch (err: unknown) {
                                setErrorMsg(
                                  err instanceof Error
                                    ? err.message
                                    : 'Failed to move assignment to Recycle Bin.'
                                );
                              }
                            }}
                            style={{
                              border: 'none',
                              background: 'none',
                              color: 'var(--aiims-token-coral-accent, #dc2626)',
                              cursor: 'pointer',
                            }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </Surface>
      )}

      {/* Quick Single-Item Authoring Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
          gap: '16px',
        }}
      >
        <Surface variant="bordered" radius="lg" padding="md">
          <form
            onSubmit={handleCreateMaterial}
            style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}
          >
            <div
              style={{
                fontSize: '14px',
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <BookOpen size={15} /> Add Course Study Material
            </div>
            <select
              aria-label="Material type"
              value={matType}
              onChange={(e) => {
                const nextType = e.target.value as 'PPT' | 'DOCUMENT' | 'HARDWARE_SPEC' | 'VIDEO';
                setMatType(nextType);
                const spec = getMaterialTypeFormatSpec(nextType);
                if (!uploadedFile) {
                  setMatFormat(spec.defaultFormat);
                } else if (
                  !isUploadFormatCompatibleWithType(
                    nextType,
                    uploadedFile.originalFileName || uploadedFile.fileFormat
                  )
                ) {
                  const keyToDelete = uploadedFile.storageKey;
                  setUploadedFile(null);
                  setSelectedFileMeta(null);
                  setUploadProgress(0);
                  if (fileInputRef.current) fileInputRef.current.value = '';
                  if (keyToDelete) {
                    apiClient.adminDeleteUploadedClarityFile(keyToDelete).catch(() => {});
                  }
                  setUploadError(
                    `Previous file "${uploadedFile.originalFileName}" is not valid for ${nextType}. Supported formats: ${spec.label}.`
                  );
                } else {
                  setUploadError(null);
                }
              }}
              style={fieldStyle}
            >
              <option value="PPT">PPT Presentation</option>
              <option value="DOCUMENT">Study Document</option>
              <option value="HARDWARE_SPEC">Hardware / AI System Spec</option>
              <option value="VIDEO">Video Session</option>
            </select>
            <input
              aria-label="Material title"
              required
              placeholder="Material Title"
              value={matTitle}
              onChange={(e) => setMatTitle(e.target.value)}
              style={fieldStyle}
            />

            {/* Drag-and-Drop File Upload Dropzone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingFile(true);
              }}
              onDragLeave={() => setIsDraggingFile(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingFile(false);
                const dropped = e.dataTransfer.files?.[0];
                if (dropped) void handleFileUploadSelected(dropped);
              }}
              style={{
                padding: '14px',
                borderRadius: '10px',
                border: isDraggingFile
                  ? '2px dashed #2563eb'
                  : '1.5px dashed var(--aiims-input-border, #cbd5e1)',
                backgroundColor: isDraggingFile ? 'rgba(37, 99, 235, 0.06)' : 'transparent',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                alignItems: 'center',
                textAlign: 'center',
              }}
            >
              <UploadCloud size={22} style={{ color: 'var(--aiims-token-sky-accent, #2563eb)' }} />
              <div style={{ fontSize: '12.5px', fontWeight: 600 }}>
                Drag and drop your file here or{' '}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  style={{
                    border: 'none',
                    background: 'none',
                    color: 'var(--aiims-token-sky-accent, #2563eb)',
                    fontWeight: 700,
                    cursor: 'pointer',
                    textDecoration: 'underline',
                    padding: 0,
                  }}
                >
                  Browse Files
                </button>
              </div>
              <div style={{ fontSize: '11.5px', color: 'var(--aiims-text-muted, #64748b)' }}>
                Supported formats: {getMaterialTypeFormatSpec(matType).label} (Max {maxUploadMb} MB)
              </div>
              {getMaterialTypeFormatSpec(matType).note && (
                <div
                  style={{
                    fontSize: '11px',
                    color: 'var(--aiims-card-amber-text, #92400e)',
                    backgroundColor: 'rgba(245, 158, 11, 0.1)',
                    border: '1px solid rgba(245, 158, 11, 0.35)',
                    borderRadius: '6px',
                    padding: '6px 8px',
                    width: '100%',
                    boxSizing: 'border-box',
                  }}
                >
                  {getMaterialTypeFormatSpec(matType).note}
                </div>
              )}
              <input
                aria-label="Choose a material file"
                ref={fileInputRef}
                type="file"
                accept={getMaterialTypeFormatSpec(matType).accept}
                style={{ display: 'none' }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleFileUploadSelected(file);
                }}
              />
              {selectedFileMeta && (
                <div
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--surface-secondary, #f8fafc)',
                    border: '1px solid var(--border-color, #e2e8f0)',
                    textAlign: 'left',
                    fontSize: '12px',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <span style={{ fontWeight: 700 }}>{selectedFileMeta.name}</span>
                    <button
                      type="button"
                      onClick={handleRemoveUploadedFile}
                      style={{
                        border: 'none',
                        background: 'none',
                        color: 'var(--aiims-token-coral-accent, #dc2626)',
                        fontSize: '11px',
                        cursor: 'pointer',
                      }}
                    >
                      Remove
                    </button>
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--aiims-text-muted, #64748b)' }}>
                    {formatFileSize(selectedFileMeta.size)}
                    {isUploadingFile && ` · Uploading ${uploadProgress}%`}
                    {uploadedFile && ' · Uploaded'}
                  </div>
                </div>
              )}
              {uploadError && (
                <div
                  style={{ fontSize: '12px', color: 'var(--aiims-token-coral-accent, #dc2626)' }}
                >
                  {uploadError}
                </div>
              )}
            </div>

            {uploadedFile && canHavePdfCopy(matType, uploadedFile.fileFormat) && (
              <ClarityPdfCopyField
                courseId={matCourseId || activeCourse?.id}
                materialType={matType}
                value={matPdfCopy}
                onChange={setMatPdfCopy}
                onBusyChange={setIsUploadingPdfCopy}
              />
            )}

            <ClarityBulkMaterialUpload
              courseId={matCourseId || activeCourse?.id}
              materialType={matType}
              isPublished={matIsPublished}
              onMaxUploadMb={setServerMaxUploadMb}
              onFinished={async (count) => {
                setSuccessMsg(
                  `${count} material${count === 1 ? '' : 's'} ${matIsPublished ? 'published' : 'saved as drafts'}.`
                );
                await loadAdminStreams();
              }}
            />

            <input
              aria-label="External / Resource URL (optional)"
              placeholder="External / Resource URL (optional)"
              value={matUrl}
              onChange={(e) => setMatUrl(e.target.value)}
              style={fieldStyle}
            />
            <textarea
              aria-label="Inline Markdown / Summary Content (optional)"
              rows={2}
              placeholder="Inline Markdown / Summary Content (optional)"
              value={matContent}
              onChange={(e) => setMatContent(e.target.value)}
              style={fieldStyle}
            />
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontSize: '12px',
                color: 'var(--text-secondary, #475569)',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={matIsPublished}
                onChange={(e) => setMatIsPublished(e.target.checked)}
              />
              <span>Publish immediately to student portal</span>
            </label>
            <Button
              type="submit"
              variant="sky"
              size="sm"
              disabled={
                isUploadingFile ||
                isUploadingPdfCopy ||
                isPublishingMat ||
                Boolean(selectedFileMeta && !uploadedFile)
              }
              icon={<Plus size={14} />}
            >
              {isUploadingFile
                ? `Uploading (${uploadProgress}%)...`
                : isPublishingMat
                  ? 'Saving...'
                  : matIsPublished
                    ? 'Publish Material'
                    : 'Save as Draft'}
            </Button>
          </form>
        </Surface>

        <Surface variant="bordered" radius="lg" padding="md">
          <form
            onSubmit={handleLinkTool}
            style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}
          >
            <div
              style={{
                fontSize: '14px',
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Wrench size={15} /> Link Catalog AI Tool
            </div>
            <input
              aria-label="AI tool name"
              required
              placeholder="Enter AI Tool Name (e.g., ChatGPT)"
              value={toolNameInput}
              onChange={(e) => setToolNameInput(e.target.value)}
              style={fieldStyle}
            />
            <input
              aria-label="AI tool URL"
              required
              type="url"
              placeholder="https://example.com"
              value={toolUrlInput}
              onChange={(e) => setToolUrlInput(e.target.value)}
              style={fieldStyle}
            />
            <input
              aria-label="Purpose or role (optional)"
              placeholder="Optional Purpose / Role Description"
              value={toolNotesInput}
              onChange={(e) => setToolNotesInput(e.target.value)}
              style={fieldStyle}
            />
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={isLinkingTool}
              icon={<Plus size={14} />}
            >
              {isLinkingTool ? 'Linking...' : 'Link Tool to Course'}
            </Button>
          </form>
        </Surface>
      </div>

      {/* Preview Stream Modal */}
      {showPreviewModal && (
        <ModalOverlay
          onClose={() => setShowPreviewModal(false)}
          label={wfTitle || 'Untitled Stream'}
          zIndex={1000}
        >
          <div
            style={{
              backgroundColor: 'var(--surface-primary, #ffffff)',
              borderRadius: '14px',
              border: '1px solid var(--border-color, #e2e8f0)',
              width: '100%',
              maxWidth: '680px',
              maxHeight: '85vh',
              overflowY: 'auto',
              padding: '22px',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <Badge variant="sky" size="sm">
                Student Portal Stream Preview
              </Badge>
              <button
                aria-label="Close"
                type="button"
                onClick={() => setShowPreviewModal(false)}
                style={{ border: 'none', background: 'none', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>
            <div>
              <div style={{ fontSize: '12px', color: 'var(--aiims-text-muted, #64748b)' }}>
                {wfCategory || 'Category'} · {wfEstimatedHours} hrs · slug:{' '}
                <code>{wfSlug || 'stream-slug'}</code>
              </div>
              <h3 style={{ margin: '4px 0', fontSize: '20px', fontWeight: 800 }}>
                {wfTitle || 'Untitled Stream'}
              </h3>
              {wfTagline && (
                <div
                  style={{
                    fontSize: '14px',
                    fontWeight: 600,
                    color: 'var(--aiims-text-secondary, #475569)',
                  }}
                >
                  {wfTagline}
                </div>
              )}
              {wfDescription && (
                <p
                  style={{
                    fontSize: '13px',
                    color: 'var(--aiims-text-secondary, #475569)',
                    marginTop: '8px',
                  }}
                >
                  {wfDescription}
                </p>
              )}
            </div>

            <div>
              <strong style={{ fontSize: '13px' }}>Study Materials ({wfMaterials.length})</strong>
              {wfMaterials.length === 0 ? (
                <div
                  style={{
                    fontSize: '12px',
                    color: 'var(--aiims-text-muted, #64748b)',
                    marginTop: '4px',
                  }}
                >
                  No study materials attached.
                </div>
              ) : (
                wfMaterials.map((m) => (
                  <div
                    key={m.localKey}
                    style={{
                      padding: '8px 10px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-color, #e2e8f0)',
                      marginTop: '6px',
                      fontSize: '12.5px',
                    }}
                  >
                    <strong>[{m.materialType}]</strong> {m.title || 'Untitled Material'}{' '}
                    {m.originalFileName ? `· ${m.originalFileName}` : ''}
                  </div>
                ))
              )}
            </div>

            <div>
              <strong style={{ fontSize: '13px' }}>Linked AI Tools ({wfAiTools.length})</strong>
              {wfAiTools.length === 0 ? (
                <div
                  style={{
                    fontSize: '12px',
                    color: 'var(--aiims-text-muted, #64748b)',
                    marginTop: '4px',
                  }}
                >
                  No AI tools linked.
                </div>
              ) : (
                wfAiTools.map((t) => {
                  const href = validateHttpUrl(t.toolUrl);
                  return (
                    <div
                      key={t.localKey}
                      style={{
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: '1px solid var(--border-color, #e2e8f0)',
                        marginTop: '6px',
                        fontSize: '12.5px',
                      }}
                    >
                      {href ? (
                        <a
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{
                            color: 'var(--aiims-token-sky-accent, #2563eb)',
                            fontWeight: 700,
                          }}
                        >
                          {t.toolName || 'AI Tool'}
                        </a>
                      ) : (
                        <strong>{t.toolName || 'AI Tool'}</strong>
                      )}
                      {t.usageNotes && (
                        <div
                          style={{ fontSize: '12px', color: 'var(--aiims-text-muted, #64748b)' }}
                        >
                          {t.usageNotes}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <Button variant="secondary" size="sm" onClick={() => setShowPreviewModal(false)}>
                Back to Editor
              </Button>
            </div>
          </div>
        </ModalOverlay>
      )}

      {/* Soft Delete Stream Confirmation Modal */}
      {confirmDeleteStream && (
        <ModalOverlay
          onClose={() => setConfirmDeleteStream(null)}
          label="Move Clarity Stream to Recycle Bin?"
          busy={isDeletingStream}
          zIndex={1000}
        >
          <div
            style={{
              backgroundColor: 'var(--surface-primary, #ffffff)',
              borderRadius: '14px',
              border: '1px solid var(--border-color, #e2e8f0)',
              width: '100%',
              maxWidth: '460px',
              padding: '20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800 }}>
              Move Clarity Stream to Recycle Bin?
            </h3>
            <p
              style={{ margin: 0, fontSize: '13px', color: 'var(--aiims-text-secondary, #475569)' }}
            >
              <strong>{confirmDeleteStream.title}</strong> and its linked materials/AI tools will be
              hidden immediately from the Student Portal and moved to the{' '}
              <strong>Permanent Recycle Bin</strong>. Files and historical student data remain
              preserved and restorable anytime.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setConfirmDeleteStream(null)}
                disabled={isDeletingStream}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleConfirmDeleteStream}
                disabled={isDeletingStream}
                icon={<Trash2 size={13} />}
              >
                {isDeletingStream ? 'Moving...' : 'Move to Recycle Bin'}
              </Button>
            </div>
          </div>
        </ModalOverlay>
      )}

      {/* Edit Single Material Modal */}
      {editingSingleMaterial && (
        <ModalOverlay
          onClose={() => setEditingSingleMaterial(null)}
          label="Edit / Replace Study Material"
          zIndex={1000}
        >
          <form
            onSubmit={handleSaveSingleMaterialEdit}
            style={{
              backgroundColor: 'var(--surface-primary, #ffffff)',
              borderRadius: '14px',
              border: '1px solid var(--border-color, #e2e8f0)',
              width: '100%',
              maxWidth: '520px',
              padding: '20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800 }}>
              Edit / Replace Study Material
            </h3>
            <InlineAlert message={errorMsg} />
            <input
              aria-label="Material title"
              required
              value={editingSingleMaterial.title}
              onChange={(e) =>
                setEditingSingleMaterial((prev) =>
                  prev ? { ...prev, title: e.target.value } : null
                )
              }
              style={fieldStyle}
            />
            <label style={{ fontSize: '12px', fontWeight: 700 }}>
              Replace File ({getMaterialTypeFormatSpec(editingSingleMaterial.materialType).label} ·
              Max {maxUploadMb} MB)
              <input
                type="file"
                accept={getMaterialTypeFormatSpec(editingSingleMaterial.materialType).accept}
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const valErr = validateClarityMaterialFile(f, editingSingleMaterial.materialType);
                  if (valErr) {
                    setEditingSingleMaterial((prev) =>
                      prev ? { ...prev, uploadError: valErr } : null
                    );
                    return;
                  }
                  setEditingSingleMaterial((prev) =>
                    prev
                      ? { ...prev, isUploading: true, uploadError: null, uploadProgress: 10 }
                      : null
                  );
                  try {
                    const res = await apiClient.adminUploadClarityMaterialFile(
                      f,
                      activeCourse?.id,
                      {
                        materialType: editingSingleMaterial.materialType,
                        onProgress: (pct) =>
                          setEditingSingleMaterial((prev) =>
                            prev ? { ...prev, uploadProgress: pct } : null
                          ),
                      }
                    );
                    if (res?.success && res.upload) {
                      setEditingSingleMaterial((prev) =>
                        prev
                          ? {
                              ...prev,
                              storageKey: res.upload.storageKey,
                              originalFileName: res.upload.originalFileName,
                              fileFormat: res.upload.fileFormat,
                              mimeType: res.upload.mimeType,
                              fileSizeBytes: res.upload.fileSizeBytes,
                              isUploading: false,
                              uploadProgress: 100,
                            }
                          : null
                      );
                    }
                  } catch (err: unknown) {
                    setEditingSingleMaterial((prev) =>
                      prev
                        ? {
                            ...prev,
                            isUploading: false,
                            uploadError: err instanceof Error ? err.message : 'Upload failed.',
                          }
                        : null
                    );
                  }
                }}
                style={{ display: 'block', marginTop: '4px' }}
              />
            </label>
            {editingSingleMaterial.originalFileName && (
              <div style={{ fontSize: '12px', color: 'var(--aiims-text-secondary, #475569)' }}>
                Current File: <strong>{editingSingleMaterial.originalFileName}</strong> (
                {editingSingleMaterial.fileFormat})
              </div>
            )}
            {editingSingleMaterial.uploadError && (
              <div style={{ fontSize: '12px', color: 'var(--aiims-token-coral-accent, #dc2626)' }}>
                {editingSingleMaterial.uploadError}
              </div>
            )}
            {editingSingleMaterial.storageKey &&
              canHavePdfCopy(
                editingSingleMaterial.materialType,
                editingSingleMaterial.fileFormat
              ) && (
                <ClarityPdfCopyField
                  courseId={activeCourse?.id}
                  materialType={editingSingleMaterial.materialType}
                  value={editingSingleMaterial.previewNew}
                  hasSavedCopy={Boolean(
                    editingSingleMaterial.previewStorageKey && !editingSingleMaterial.previewNew
                  )}
                  onChange={(next) =>
                    setEditingSingleMaterial((prev) =>
                      prev
                        ? {
                            ...prev,
                            previewNew: next,
                            previewStorageKey: next?.storageKey ?? null,
                            previewFileSizeBytes: next?.fileSizeBytes ?? null,
                          }
                        : null
                    )
                  }
                  onBusyChange={(busy) =>
                    setEditingSingleMaterial((prev) =>
                      prev ? { ...prev, isUploadingPreview: busy } : null
                    )
                  }
                />
              )}
            <input
              aria-label="External URL (optional)"
              placeholder="External URL (optional)"
              value={editingSingleMaterial.externalUrl}
              onChange={(e) =>
                setEditingSingleMaterial((prev) =>
                  prev ? { ...prev, externalUrl: e.target.value } : null
                )
              }
              style={fieldStyle}
            />
            <textarea
              aria-label="Markdown or summary content"
              rows={3}
              placeholder="Markdown / Summary Content"
              value={editingSingleMaterial.contentBody}
              onChange={(e) =>
                setEditingSingleMaterial((prev) =>
                  prev ? { ...prev, contentBody: e.target.value } : null
                )
              }
              style={fieldStyle}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setEditingSingleMaterial(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={
                  editingSingleMaterial.isUploading || editingSingleMaterial.isUploadingPreview
                }
              >
                Save Changes
              </Button>
            </div>
          </form>
        </ModalOverlay>
      )}

      {/* Edit Single AI Tool Modal */}
      {editingSingleTool && (
        <ModalOverlay
          onClose={() => setEditingSingleTool(null)}
          label="Edit Linked AI Tool"
          zIndex={1000}
        >
          <form
            onSubmit={handleSaveSingleToolEdit}
            style={{
              backgroundColor: 'var(--surface-primary, #ffffff)',
              borderRadius: '14px',
              border: '1px solid var(--border-color, #e2e8f0)',
              width: '100%',
              maxWidth: '460px',
              padding: '20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800 }}>Edit Linked AI Tool</h3>
            <InlineAlert message={errorMsg} />
            <input
              aria-label="AI tool name"
              required
              placeholder="Tool Name"
              value={editingSingleTool.toolName}
              onChange={(e) =>
                setEditingSingleTool((prev) =>
                  prev ? { ...prev, toolName: e.target.value } : null
                )
              }
              style={fieldStyle}
            />
            <input
              aria-label="AI tool URL"
              required
              type="url"
              placeholder="https://example.com"
              value={editingSingleTool.toolUrl}
              onChange={(e) =>
                setEditingSingleTool((prev) => (prev ? { ...prev, toolUrl: e.target.value } : null))
              }
              style={fieldStyle}
            />
            <input
              aria-label="Purpose or notes (optional)"
              placeholder="Optional Purpose / Notes"
              value={editingSingleTool.usageNotes}
              onChange={(e) =>
                setEditingSingleTool((prev) =>
                  prev ? { ...prev, usageNotes: e.target.value } : null
                )
              }
              style={fieldStyle}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setEditingSingleTool(null)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm">
                Save AI Tool
              </Button>
            </div>
          </form>
        </ModalOverlay>
      )}
      {/* Scoped Learning-Level Question Management Modal */}
      {(() => {
        const activeQuestionLevel =
          selectedStream && activeCourse && activeQuestionLevelId
            ? activeCourse.levels.find((l) => l.id === activeQuestionLevelId) || null
            : null;
        if (!selectedStream || !activeCourse || !activeQuestionLevel) return null;
        return (
          <ClarityLevelQuestionModal
            streamTitle={selectedStream.title}
            courseTitle={activeCourse.title}
            level={activeQuestionLevel}
            onClose={() => setActiveQuestionLevelId(null)}
            onChanged={loadAdminStreams}
          />
        );
      })()}
    </div>
  );
};
