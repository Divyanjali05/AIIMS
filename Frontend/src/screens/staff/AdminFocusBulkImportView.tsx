import React, { useMemo, useRef, useState } from 'react';
import {
  Upload,
  Download,
  Eye,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  FileSpreadsheet,
  FileJson,
  FileText,
  Trash2,
  RefreshCw,
  Plus,
  ChevronDown,
  ChevronUp,
  CheckSquare,
  Square,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import {
  FocusBulkImportEditableQuestion,
  FocusBulkImportPreviewResponse,
  FocusBulkImportPreviewRow,
  FocusChallengeTier,
} from '../../types';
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

interface AdminFocusBulkImportViewProps {
  availableSets: AdminFocusSetOption[];
  onImported: (summaryMsg: string) => void;
}

interface EditablePreviewItem {
  localId: string;
  rowNumber: number;
  selected: boolean;
  expanded: boolean;
  status: 'VALID' | 'INVALID' | 'DUPLICATE';
  errors: string[];
  warnings: string[];
  duplicateOf?: string;
  data: FocusBulkImportEditableQuestion;
}

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const DOCUMENT_EXTENSIONS = ['.pdf', '.doc', '.docx', '.ppt', '.pptx'] as const;
const LEGACY_TEXT_EXTENSIONS = ['.csv', '.json'] as const;
const CANONICAL_MIME_BY_EXT: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

const CORE_DOMAINS = [
  'Prompt Engineering',
  'Evaluation & Auditing',
  'Agentic Systems',
  'AI Fundamentals',
  'General Practice',
];

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getFileExt(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx).toLowerCase() : '';
}

function validateEditableLocally(q: FocusBulkImportEditableQuestion): string[] {
  const errs: string[] = [];
  if (q.title.trim().length < 3) errs.push('Question title must be at least 3 characters.');
  if (q.description.trim().length < 5)
    errs.push('Question description must be at least 5 characters.');
  if (q.domain.trim().length < 2) errs.push('Domain/category is required.');
  if (!['Easy', 'Medium', 'Hard'].includes(q.difficulty)) {
    errs.push('Difficulty must be Easy, Medium, or Hard.');
  }
  const strict = q.status === 'APPROVED';
  if (q.questionType === 'MCQ') {
    const validOpts = q.options.filter((o) => o.id.trim() && o.label.trim());
    const ids = new Set(validOpts.map((o) => o.id.trim().toUpperCase()));
    if (validOpts.length < 2) {
      errs.push('MCQ requires at least 2 non-empty options.');
    } else if (ids.size !== validOpts.length) {
      errs.push('MCQ option IDs must be unique.');
    }
    const corr = (q.correctOptionId || '').trim();
    if (!corr || !validOpts.some((o) => o.id.trim() === corr)) {
      errs.push('Correct answer option must match one of the provided MCQ options.');
    }
    if (strict && q.explanation.trim().length < 3) {
      errs.push('Explanation is required before setting status to APPROVED.');
    }
  } else if (strict) {
    if (q.instructions.trim().length < 5) {
      errs.push('Instructions must be at least 5 characters before setting status to APPROVED.');
    }
    if (q.expectedCriteria.filter((c) => c.trim()).length === 0) {
      errs.push('Expected criteria are required before setting status to APPROVED.');
    }
  }
  return errs;
}

function mapPreviewRowToEditableItem(
  row: FocusBulkImportPreviewRow,
  idx: number
): EditablePreviewItem {
  const norm = row.normalized;
  const questionType: 'MCQ' | 'PROMPT' =
    (norm?.questionType || row.questionType || 'MCQ').toUpperCase() === 'PROMPT' ? 'PROMPT' : 'MCQ';
  const rawDiff = norm?.difficulty ?? row.difficulty ?? '';
  const difficulty: FocusChallengeTier | '' =
    rawDiff === 'Easy' || rawDiff === 'Medium' || rawDiff === 'Hard' ? rawDiff : '';
  const targetStatusRaw = (norm?.status || row.targetStatus || 'DRAFT').toUpperCase();
  const status: FocusBulkImportEditableQuestion['status'] =
    targetStatusRaw === 'APPROVED' ||
    targetStatusRaw === 'PENDING' ||
    targetStatusRaw === 'REJECTED' ||
    targetStatusRaw === 'DRAFT'
      ? targetStatusRaw
      : 'DRAFT';

  const data: FocusBulkImportEditableQuestion = {
    title: norm?.title ?? (row.title && !row.title.startsWith('(Row ') ? row.title : ''),
    description: norm?.description ?? row.description ?? '',
    instructions: norm?.instructions ?? row.instructions ?? '',
    difficulty,
    domain: norm?.domain ?? (row.domain && row.domain !== 'Unspecified' ? row.domain : ''),
    questionType,
    options: Array.isArray(norm?.options)
      ? norm!.options
      : Array.isArray(row.options)
        ? row.options
        : [],
    correctOptionId: norm?.correctOptionId ?? row.correctOptionId ?? null,
    explanation: norm?.explanation ?? row.explanation ?? '',
    expectedCriteria: Array.isArray(norm?.expectedCriteria)
      ? norm!.expectedCriteria
      : Array.isArray(row.expectedCriteria)
        ? row.expectedCriteria
        : [],
    status,
    warnings: norm?.warnings ?? row.warnings ?? [],
  };

  const warnings = row.warnings || [];
  return {
    localId: `row-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
    rowNumber: row.rowNumber,
    selected: row.status === 'VALID',
    expanded: row.status !== 'VALID' || warnings.length > 0,
    status: row.status,
    errors: row.errors || [],
    warnings,
    duplicateOf: row.duplicateOf,
    data,
  };
}

export const AdminFocusBulkImportView: React.FC<AdminFocusBulkImportViewProps> = ({
  availableSets,
  onImported,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);

  const [sourceMode, setSourceMode] = useState<'document' | 'csv' | 'json'>('document');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);

  const [rawContent, setRawContent] = useState('');
  const [targetSetId, setTargetSetId] = useState('');

  const [documentMeta, setDocumentMeta] = useState<{
    fileName: string;
    fileFormat?: string;
    fileSizeBytes?: number;
    extractionMethod?: string;
    usedOcr?: boolean;
    isLikelyScannedPdf?: boolean;
    documentWarnings: string[];
    extractedCharCount?: number;
  } | null>(null);

  const [editableItems, setEditableItems] = useState<EditablePreviewItem[]>([]);
  const [hasPreviewLoaded, setHasPreviewLoaded] = useState(false);
  const [bulkDefaultDomain, setBulkDefaultDomain] = useState('Prompt Engineering');

  const [loadingPreview, setLoadingPreview] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [importSummary, setImportSummary] = useState<{
    insertedCount: number;
    skippedInvalidCount: number;
    skippedDuplicateCount: number;
    attachedToSetCount: number;
  } | null>(null);

  const counts = useMemo(() => {
    const valid = editableItems.filter((i) => i.status === 'VALID').length;
    const invalid = editableItems.filter((i) => i.status === 'INVALID').length;
    const duplicate = editableItems.filter((i) => i.status === 'DUPLICATE').length;
    const review = editableItems.filter(
      (i) => i.warnings.length > 0 || i.status !== 'VALID'
    ).length;
    const selectedValid = editableItems.filter((i) => i.selected && i.status === 'VALID').length;
    return {
      total: editableItems.length,
      valid,
      invalid,
      duplicate,
      review,
      selectedValid,
    };
  }, [editableItems]);

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '7px 10px',
    borderRadius: '8px',
    border: '1px solid var(--aiims-border-card, #cbd5e1)',
    backgroundColor: 'var(--aiims-bg-card, #ffffff)',
    color: 'var(--aiims-text-heading, #0f172a)',
    fontSize: '12.5px',
    boxSizing: 'border-box',
  };

  const resetPreviewAndFile = () => {
    if (uploadAbortRef.current) {
      uploadAbortRef.current.abort();
      uploadAbortRef.current = null;
    }
    setSelectedFile(null);
    setUploadProgress(0);
    setDocumentMeta(null);
    setEditableItems([]);
    setHasPreviewLoaded(false);
    setImportSummary(null);
    setErrorMsg(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleDownloadTemplate = async (fmt: 'csv' | 'json') => {
    setErrorMsg(null);
    try {
      const content = await apiClient.adminGetFocusImportTemplate(fmt);
      const blob = new Blob([content], {
        type: fmt === 'json' ? 'application/json' : 'text/csv',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        fmt === 'json'
          ? 'aiims-focus-questions-template.json'
          : 'aiims-focus-questions-template.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to download template.');
    }
  };

  const processDocumentUpload = async (file: File) => {
    const ext = getFileExt(file.name);
    if (file.size <= 0) {
      setErrorMsg('Selected file is empty (0 bytes). Please choose a valid document.');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setErrorMsg(
        `File "${file.name}" (${formatBytes(file.size)}) exceeds the 25 MB maximum upload limit.`
      );
      return;
    }

    setErrorMsg(null);
    setImportSummary(null);
    setSelectedFile(file);
    setSourceMode('document');
    setUploadProgress(5);
    setLoadingPreview(true);

    const controller = new AbortController();
    uploadAbortRef.current = controller;

    // Ensure canonical MIME if OS/browser left file.type blank
    const uploadFile =
      file.type && file.type.trim()
        ? file
        : new File([file], file.name, {
            type: CANONICAL_MIME_BY_EXT[ext] || 'application/octet-stream',
          });

    try {
      const res = (await apiClient.adminPreviewFocusDocumentImport(uploadFile, {
        onProgress: (pct) => setUploadProgress(pct),
        signal: controller.signal,
      })) as FocusBulkImportPreviewResponse & { error?: string };

      if (!res?.success) {
        setErrorMsg(res?.error || 'Failed to extract questions from uploaded document.');
        setEditableItems([]);
        setHasPreviewLoaded(false);
        return;
      }

      setDocumentMeta({
        fileName: res.fileName || file.name,
        fileFormat: res.fileFormat,
        fileSizeBytes: res.fileSizeBytes ?? file.size,
        extractionMethod: res.extractionMethod,
        usedOcr: res.usedOcr,
        isLikelyScannedPdf: res.isLikelyScannedPdf,
        documentWarnings: res.documentWarnings || [],
        extractedCharCount: res.extractedCharCount,
      });

      const mapped = (res.rows || []).map((row, idx) => mapPreviewRowToEditableItem(row, idx));
      setEditableItems(mapped);
      setHasPreviewLoaded(true);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to upload or extract questions from file.'
      );
      setEditableItems([]);
      setHasPreviewLoaded(false);
    } finally {
      setLoadingPreview(false);
      uploadAbortRef.current = null;
    }
  };

  const handleSelectedFile = (file: File | undefined | null) => {
    if (!file) return;
    setErrorMsg(null);
    const ext = getFileExt(file.name);

    if ((LEGACY_TEXT_EXTENSIONS as readonly string[]).includes(ext)) {
      const nextFormat = ext === '.json' ? 'json' : 'csv';
      setSourceMode(nextFormat);
      setSelectedFile(file);
      setDocumentMeta(null);
      setUploadProgress(100);
      const reader = new FileReader();
      reader.onload = () => {
        setRawContent(String(reader.result || ''));
        setEditableItems([]);
        setHasPreviewLoaded(false);
        setImportSummary(null);
      };
      reader.readAsText(file);
      return;
    }

    if ((DOCUMENT_EXTENSIONS as readonly string[]).includes(ext)) {
      void processDocumentUpload(file);
      return;
    }

    setErrorMsg(
      `Unsupported file extension "${ext || '(none)'}". Supported formats: PDF (.pdf), Word (.doc, .docx), PowerPoint (.ppt, .pptx), CSV (.csv), JSON (.json).`
    );
  };

  const handlePreviewCsvOrJson = async () => {
    if (sourceMode === 'document') {
      if (selectedFile) {
        await processDocumentUpload(selectedFile);
      } else {
        setErrorMsg('Please select or drop a document file first.');
      }
      return;
    }
    setErrorMsg(null);
    setImportSummary(null);
    if (!rawContent.trim()) {
      setErrorMsg('Please upload a CSV/JSON file or paste content to preview.');
      return;
    }
    setLoadingPreview(true);
    try {
      const res = (await apiClient.adminPreviewFocusImport({
        format: sourceMode,
        content: rawContent,
      })) as FocusBulkImportPreviewResponse & { error?: string };
      if (res?.success) {
        setDocumentMeta(null);
        setEditableItems((res.rows || []).map((row, idx) => mapPreviewRowToEditableItem(row, idx)));
        setHasPreviewLoaded(true);
      } else {
        setEditableItems([]);
        setHasPreviewLoaded(false);
        setErrorMsg(res?.error || 'Failed to validate import payload.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Preview request failed.');
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleRevalidateAgainstDb = async () => {
    if (editableItems.length === 0) return;
    setErrorMsg(null);
    setLoadingPreview(true);
    try {
      const res = (await apiClient.adminPreviewFocusImport({
        format: 'structured',
        questions: editableItems.map((item) => ({
          ...item.data,
          warnings: item.warnings,
        })) as unknown as Array<Record<string, unknown>>,
      })) as FocusBulkImportPreviewResponse & { error?: string };

      if (res?.success && Array.isArray(res.rows)) {
        setEditableItems((prev) =>
          res.rows.map((row, idx) => {
            const next = mapPreviewRowToEditableItem(row, idx);
            const prevItem = prev[idx];
            return {
              ...next,
              expanded: prevItem?.expanded ?? next.expanded,
              selected:
                row.status === 'VALID'
                  ? prevItem?.status === 'INVALID'
                    ? true
                    : (prevItem?.selected ?? true)
                  : false,
            };
          })
        );
      } else {
        setErrorMsg(res?.error || 'Failed to re-validate rows against database.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Re-validation request failed.');
    } finally {
      setLoadingPreview(false);
    }
  };

  const updateItemData = (
    localId: string,
    updater: (prev: FocusBulkImportEditableQuestion) => FocusBulkImportEditableQuestion
  ) => {
    setEditableItems((prev) =>
      prev.map((item) => {
        if (item.localId !== localId) return item;
        const nextData = updater(item.data);
        const errs = validateEditableLocally(nextData);
        const wasDup = Boolean(item.duplicateOf);
        const nextStatus: EditablePreviewItem['status'] =
          errs.length > 0 ? 'INVALID' : wasDup ? 'DUPLICATE' : 'VALID';
        return {
          ...item,
          data: nextData,
          errors: errs.length > 0 ? errs : wasDup && item.duplicateOf ? [item.duplicateOf] : [],
          status: nextStatus,
          selected: nextStatus === 'VALID' ? item.selected : false,
        };
      })
    );
  };

  const handleRemoveItem = (localId: string) => {
    setEditableItems((prev) => prev.filter((i) => i.localId !== localId));
  };

  const handleApplyDomainToBlankRows = () => {
    const cleanDomain = bulkDefaultDomain.trim();
    if (cleanDomain.length < 2) return;
    setEditableItems((prev) =>
      prev.map((item) => {
        if (item.data.domain.trim().length >= 2) return item;
        const nextData = { ...item.data, domain: cleanDomain };
        const errs = validateEditableLocally(nextData);
        const wasDup = Boolean(item.duplicateOf);
        const nextStatus: EditablePreviewItem['status'] =
          errs.length > 0 ? 'INVALID' : wasDup ? 'DUPLICATE' : 'VALID';
        return {
          ...item,
          data: nextData,
          errors: errs.length > 0 ? errs : wasDup && item.duplicateOf ? [item.duplicateOf] : [],
          status: nextStatus,
          selected: nextStatus === 'VALID' ? true : item.selected,
        };
      })
    );
  };

  const handleConfirmImport = async () => {
    const selectedQuestions = editableItems
      .filter((item) => item.selected && item.status === 'VALID')
      .map((item) => ({
        ...item.data,
        warnings: item.warnings,
      }));

    if (selectedQuestions.length === 0) {
      setErrorMsg('Select at least one valid question before confirming import.');
      return;
    }

    setErrorMsg(null);
    setConfirming(true);
    try {
      const res = await apiClient.adminConfirmFocusImport({
        questions: selectedQuestions as unknown as Array<Record<string, unknown>>,
        sourceFormat: documentMeta?.fileFormat || sourceMode,
        fileName: documentMeta?.fileName || selectedFile?.name,
        targetSetId: targetSetId || null,
      });

      if (res?.success) {
        const summary = {
          insertedCount: res.insertedCount || 0,
          skippedInvalidCount: res.skippedInvalidCount || 0,
          skippedDuplicateCount: res.skippedDuplicateCount || 0,
          attachedToSetCount: res.attachedToSetCount || 0,
        };
        setImportSummary(summary);
        onImported(
          `Bulk import complete: ${summary.insertedCount} inserted, ${summary.skippedInvalidCount} invalid skipped, ${summary.skippedDuplicateCount} duplicates skipped.`
        );
      } else {
        setErrorMsg(res?.error || 'Bulk import failed.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Bulk import failed.');
    } finally {
      setConfirming(false);
    }
  };

  const selectStyle: React.CSSProperties = {
    padding: '8px 10px',
    borderRadius: '8px',
    border: '1px solid var(--aiims-border-card, #cbd5e1)',
    backgroundColor: 'var(--aiims-bg-card, #ffffff)',
    color: 'var(--aiims-text-heading, #0f172a)',
    fontSize: '12.5px',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <Surface variant="bordered" radius="lg" padding="lg">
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
            <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800 }}>
              Focus Question Import (PDF, Word, PowerPoint, CSV &amp; JSON)
            </h3>
            <p
              style={{
                margin: '4px 0 0',
                fontSize: '13px',
                color: 'var(--aiims-text-secondary, #64748b)',
              }}
            >
              Upload question documents (.pdf, .doc, .docx, .ppt, .pptx) or CSV/JSON files, review
              and edit extracted questions in the interactive preview, detect duplicates against the
              question bank, and insert inside an atomic transaction.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <Button
              variant="outline"
              size="sm"
              icon={<Download size={14} />}
              onClick={() => handleDownloadTemplate('csv')}
            >
              CSV Template
            </Button>
            <Button
              variant="outline"
              size="sm"
              icon={<Download size={14} />}
              onClick={() => handleDownloadTemplate('json')}
            >
              JSON Template
            </Button>
          </div>
        </div>

        {/* Source Mode Switcher */}
        <div style={{ display: 'flex', gap: '10px', marginTop: '14px', flexWrap: 'wrap' }}>
          <Button
            size="sm"
            variant={sourceMode === 'document' ? 'primary' : 'outline'}
            icon={<FileText size={14} />}
            onClick={() => setSourceMode('document')}
          >
            Document Upload (.pdf / .doc / .docx / .ppt / .pptx)
          </Button>
          <Button
            size="sm"
            variant={sourceMode === 'csv' ? 'primary' : 'outline'}
            icon={<FileSpreadsheet size={14} />}
            onClick={() => setSourceMode('csv')}
          >
            CSV Mode
          </Button>
          <Button
            size="sm"
            variant={sourceMode === 'json' ? 'primary' : 'outline'}
            icon={<FileJson size={14} />}
            onClick={() => setSourceMode('json')}
          >
            JSON Mode
          </Button>
        </div>

        {/* Drag-and-Drop File Upload Area */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDragging(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDragging(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDragging(false);
            handleSelectedFile(e.dataTransfer.files?.[0]);
          }}
          style={{
            marginTop: '14px',
            borderRadius: '12px',
            border: isDragging
              ? '2px dashed #7c3aed'
              : '2px dashed var(--aiims-border-card, #cbd5e1)',
            backgroundColor: isDragging
              ? 'rgba(124, 58, 237, 0.06)'
              : 'var(--aiims-bg-card-subtle, #f8fafc)',
            padding: '22px 16px',
            textAlign: 'center',
            transition: 'all 0.15s ease',
          }}
        >
          <input
            aria-label="Choose a question file"
            ref={fileInputRef}
            type="file"
            accept=".pdf,.doc,.docx,.ppt,.pptx,.csv,.json"
            onChange={(e) => handleSelectedFile(e.target.files?.[0])}
            style={{ display: 'none' }}
          />
          <div
            style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}
          >
            <Upload size={26} color="var(--aiims-token-lavender-accent, #7c3aed)" />
            <div
              style={{
                fontSize: '14px',
                fontWeight: 700,
                color: 'var(--aiims-text-heading, #0f172a)',
              }}
            >
              Drag and drop your question file here or Browse Files
            </div>
            <div style={{ fontSize: '12px', color: 'var(--aiims-text-secondary, #64748b)' }}>
              Supported formats: <strong>PDF (.pdf)</strong>, <strong>Word (.doc, .docx)</strong>,{' '}
              <strong>PowerPoint (.ppt, .pptx)</strong>, plus backward-compatible{' '}
              <strong>CSV</strong> &amp; <strong>JSON</strong> (max 25 MB)
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '4px' }}>
              <Button
                type="button"
                size="sm"
                variant="primary"
                icon={<Upload size={14} />}
                onClick={() => fileInputRef.current?.click()}
              >
                {selectedFile ? 'Replace File' : 'Browse Files'}
              </Button>
              {selectedFile && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  icon={<Trash2 size={14} />}
                  onClick={resetPreviewAndFile}
                >
                  Remove File
                </Button>
              )}
            </div>
          </div>

          {/* Selected File Details + Progress Bar */}
          {selectedFile && (
            <div
              style={{
                marginTop: '14px',
                padding: '10px 14px',
                borderRadius: '10px',
                border: '1px solid var(--aiims-border-card, #e2e8f0)',
                backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                textAlign: 'left',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '8px',
                  fontSize: '13px',
                }}
              >
                <div
                  style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}
                >
                  <FileText size={16} color="var(--aiims-token-lavender-accent, #7c3aed)" />
                  <strong>{selectedFile.name}</strong>
                  <Badge variant="neutral" size="sm">
                    {formatBytes(selectedFile.size)}
                  </Badge>
                  <Badge variant="purple" size="sm">
                    {(getFileExt(selectedFile.name).replace('.', '') || sourceMode).toUpperCase()}
                  </Badge>
                </div>
                <span
                  style={{
                    fontSize: '12px',
                    fontWeight: 700,
                    color: 'var(--aiims-token-lavender-accent, #7c3aed)',
                  }}
                >
                  {loadingPreview
                    ? `Uploading & Extracting (${uploadProgress}%)...`
                    : `${uploadProgress}% Complete`}
                </span>
              </div>
              <div
                style={{
                  marginTop: '8px',
                  height: '6px',
                  borderRadius: '999px',
                  backgroundColor: 'var(--aiims-bg-card-subtle, #e2e8f0)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${uploadProgress}%`,
                    height: '100%',
                    backgroundColor: '#7c3aed',
                    transition: 'width 0.2s ease',
                  }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Raw CSV/JSON Editor (preserved for CSV/JSON mode) */}
        {sourceMode !== 'document' && (
          <>
            <textarea
              aria-label={
                sourceMode === 'csv'
                  ? 'Paste CSV rows or upload a .csv file above...'
                  : 'Paste JSON array of question objects or upload a .json file above...'
              }
              rows={8}
              value={rawContent}
              onChange={(e) => {
                setRawContent(e.target.value);
                setHasPreviewLoaded(false);
                setEditableItems([]);
              }}
              placeholder={
                sourceMode === 'csv'
                  ? 'Paste CSV rows or upload a .csv file above...'
                  : 'Paste JSON array of question objects or upload a .json file above...'
              }
              style={{
                width: '100%',
                marginTop: '12px',
                padding: '12px',
                borderRadius: '10px',
                border: '1px solid var(--aiims-border-card, #cbd5e1)',
                backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                color: 'var(--aiims-text-heading, #0f172a)',
                fontFamily: 'monospace',
                fontSize: '12px',
                boxSizing: 'border-box',
              }}
            />
            <div style={{ marginTop: '10px', display: 'flex', justifyContent: 'flex-end' }}>
              <Button
                variant="secondary"
                size="sm"
                icon={<Eye size={14} />}
                disabled={loadingPreview}
                onClick={handlePreviewCsvOrJson}
              >
                {loadingPreview ? 'Validating...' : `Preview ${sourceMode.toUpperCase()} Import`}
              </Button>
            </div>
          </>
        )}

        {/* Extracted Document Info & Warnings */}
        {documentMeta && documentMeta.documentWarnings.length > 0 && (
          <div
            style={{
              marginTop: '12px',
              padding: '10px 14px',
              borderRadius: '8px',
              backgroundColor: 'var(--aiims-card-amber-bg, #fef3c7)',
              color: 'var(--aiims-card-amber-text, #92400e)',
              fontSize: '12.5px',
              display: 'flex',
              flexDirection: 'column',
              gap: '4px',
            }}
          >
            <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}>
              <AlertTriangle size={15} /> Document Extraction Notes ({documentMeta.extractionMethod}
              )
            </div>
            {documentMeta.documentWarnings.map((w, idx) => (
              <div key={idx}>• {w}</div>
            ))}
          </div>
        )}

        {errorMsg && (
          <div
            style={{
              marginTop: '12px',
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
            <AlertCircle size={16} />
            <span>{errorMsg}</span>
          </div>
        )}

        {importSummary && (
          <div
            style={{
              marginTop: '12px',
              padding: '12px 14px',
              borderRadius: '10px',
              backgroundColor: 'var(--aiims-card-mint-bg, #dcfce7)',
              color: 'var(--aiims-card-mint-text, #166534)',
              fontSize: '13px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              flexWrap: 'wrap',
            }}
          >
            <CheckCircle2 size={16} />
            <strong>Import Committed:</strong> {importSummary.insertedCount} inserted ·{' '}
            {importSummary.skippedInvalidCount} invalid skipped ·{' '}
            {importSummary.skippedDuplicateCount} duplicates skipped
            {importSummary.attachedToSetCount > 0 &&
              ` · ${importSummary.attachedToSetCount} attached to Draft set`}
          </div>
        )}
      </Surface>

      {/* Interactive Editable Import Preview */}
      {hasPreviewLoaded && (
        <Surface variant="bordered" radius="lg" padding="lg">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '12px',
              marginBottom: '12px',
            }}
          >
            <div>
              <h4 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>
                Interactive Import Preview &amp; Review ({counts.total} extracted)
              </h4>
              <div
                style={{
                  marginTop: '6px',
                  display: 'flex',
                  gap: '8px',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                }}
              >
                <Badge variant="success" size="sm">
                  Valid Ready: {counts.valid}
                </Badge>
                <Badge variant="warning" size="sm">
                  Flagged for Review: {counts.review}
                </Badge>
                <Badge variant="coral" size="sm">
                  Invalid / Incomplete: {counts.invalid}
                </Badge>
                <Badge variant="neutral" size="sm">
                  Duplicates: {counts.duplicate}
                </Badge>
                <Badge variant="purple" size="sm">
                  Selected: {counts.selectedValid}
                </Badge>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
              <select
                aria-label="Target practice set"
                value={targetSetId}
                onChange={(e) => setTargetSetId(e.target.value)}
                style={selectStyle}
              >
                <option value="">Save to Question Bank Only (Optional Set)</option>
                {availableSets
                  .filter((s) => !s.isPublished)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      Draft Set #{s.setNumber}: {s.title} ({s.difficulty} · {s.questionCount}/10)
                    </option>
                  ))}
              </select>
              <Button
                variant="primary"
                size="sm"
                icon={<CheckCircle2 size={14} />}
                disabled={confirming || counts.selectedValid === 0}
                onClick={handleConfirmImport}
              >
                {confirming
                  ? 'Saving questions...'
                  : `Confirm & Import Selected (${counts.selectedValid})`}
              </Button>
            </div>
          </div>

          {/* Bulk Review Toolbar */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '10px',
              padding: '10px 12px',
              borderRadius: '10px',
              backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
              border: '1px solid var(--aiims-border-card, #e2e8f0)',
              marginBottom: '12px',
            }}
          >
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              <Button
                type="button"
                size="sm"
                variant="outline"
                icon={<CheckSquare size={13} />}
                onClick={() =>
                  setEditableItems((prev) =>
                    prev.map((i) => ({ ...i, selected: i.status === 'VALID' }))
                  )
                }
              >
                Select All Valid
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                icon={<Square size={13} />}
                onClick={() =>
                  setEditableItems((prev) => prev.map((i) => ({ ...i, selected: false })))
                }
              >
                Deselect All
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                icon={<Trash2 size={13} />}
                onClick={() => setEditableItems((prev) => prev.filter((i) => i.status === 'VALID'))}
              >
                Remove Invalid/Duplicates
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                icon={<RefreshCw size={13} />}
                disabled={loadingPreview || editableItems.length === 0}
                onClick={handleRevalidateAgainstDb}
              >
                Re-check DB Duplicates
              </Button>
            </div>

            <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
              <select
                aria-label="Default domain"
                value={bulkDefaultDomain}
                onChange={(e) => setBulkDefaultDomain(e.target.value)}
                style={selectStyle}
              >
                {CORE_DOMAINS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={handleApplyDomainToBlankRows}
              >
                Apply Domain to Blank Rows
              </Button>
            </div>
          </div>

          {/* Editable Row Cards */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {editableItems.map((item, idx) => {
              const borderColor =
                item.status === 'VALID'
                  ? item.warnings.length > 0
                    ? '#f59e0b'
                    : 'var(--aiims-border-card, #e2e8f0)'
                  : '#ef4444';
              return (
                <div
                  key={item.localId}
                  style={{
                    borderRadius: '10px',
                    border: `1.5px solid ${borderColor}`,
                    backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                    padding: '12px',
                  }}
                >
                  {/* Row Summary Header */}
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '10px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        flex: '1 1 320px',
                      }}
                    >
                      <input
                        aria-label="Include this question"
                        type="checkbox"
                        checked={item.selected}
                        disabled={item.status !== 'VALID'}
                        title={
                          item.status !== 'VALID'
                            ? 'Fix validation errors or duplicate conflict before selecting'
                            : 'Include in import'
                        }
                        onChange={(e) =>
                          setEditableItems((prev) =>
                            prev.map((row) =>
                              row.localId === item.localId
                                ? { ...row, selected: e.target.checked }
                                : row
                            )
                          )
                        }
                      />
                      <span
                        style={{
                          fontSize: '12px',
                          fontWeight: 800,
                          color: 'var(--aiims-text-muted, #64748b)',
                        }}
                      >
                        #{idx + 1}
                      </span>
                      <Badge
                        variant={
                          item.status === 'VALID'
                            ? 'success'
                            : item.status === 'DUPLICATE'
                              ? 'warning'
                              : 'coral'
                        }
                        size="sm"
                      >
                        {item.status}
                      </Badge>
                      {item.warnings.length > 0 && item.status === 'VALID' && (
                        <Badge variant="warning" size="sm">
                          NEEDS REVIEW
                        </Badge>
                      )}
                      <Badge variant="neutral" size="sm">
                        {item.data.questionType}
                      </Badge>
                      <Badge
                        variant={
                          item.data.difficulty === 'Hard'
                            ? 'coral'
                            : item.data.difficulty === 'Medium'
                              ? 'warning'
                              : item.data.difficulty === 'Easy'
                                ? 'success'
                                : 'neutral'
                        }
                        size="sm"
                      >
                        {item.data.difficulty || 'No Difficulty'}
                      </Badge>
                      <strong
                        style={{
                          fontSize: '13.5px',
                          color: 'var(--aiims-text-heading, #0f172a)',
                        }}
                      >
                        {item.data.title || '(Untitled Question)'}
                      </strong>
                    </div>

                    <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        icon={item.expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                        onClick={() =>
                          setEditableItems((prev) =>
                            prev.map((r) =>
                              r.localId === item.localId ? { ...r, expanded: !r.expanded } : r
                            )
                          )
                        }
                      >
                        {item.expanded ? 'Hide Editor' : 'Edit Question'}
                      </Button>
                      <button
                        aria-label="Remove question from import batch"
                        type="button"
                        onClick={() => handleRemoveItem(item.localId)}
                        title="Remove question from import batch"
                        style={{
                          border: 'none',
                          background: 'none',
                          color: 'var(--aiims-token-coral-accent, #dc2626)',
                          cursor: 'pointer',
                          padding: '5px',
                        }}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>

                  {/* Validation Errors & Review Warnings */}
                  {item.errors.length > 0 && (
                    <div
                      style={{
                        marginTop: '8px',
                        padding: '8px 10px',
                        borderRadius: '8px',
                        backgroundColor: 'var(--aiims-card-rose-bg, #fef2f2)',
                        color: 'var(--aiims-card-rose-text, #b91c1c)',
                        fontSize: '12px',
                      }}
                    >
                      {item.errors.map((errText, errIdx) => (
                        <div key={errIdx}>• {errText}</div>
                      ))}
                    </div>
                  )}

                  {item.warnings.length > 0 && (
                    <div
                      style={{
                        marginTop: '6px',
                        padding: '7px 10px',
                        borderRadius: '8px',
                        backgroundColor: 'var(--aiims-card-amber-bg, #fffbeb)',
                        color: 'var(--aiims-card-amber-text, #92400e)',
                        fontSize: '12px',
                      }}
                    >
                      {item.warnings.map((wText, wIdx) => (
                        <div key={wIdx}>• Review flag: {wText}</div>
                      ))}
                    </div>
                  )}

                  {/* Full Inline Editable Fields */}
                  {item.expanded && (
                    <div
                      style={{
                        marginTop: '12px',
                        paddingTop: '12px',
                        borderTop: '1px solid var(--aiims-border-card, #e2e8f0)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '10px',
                      }}
                    >
                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: '2fr 120px 1fr 120px 120px',
                          gap: '8px',
                        }}
                      >
                        <div>
                          <div style={{ fontSize: '11px', fontWeight: 700, marginBottom: '3px' }}>
                            Question Title
                          </div>
                          <input
                            aria-label="Question Title"
                            value={item.data.title}
                            onChange={(e) =>
                              updateItemData(item.localId, (d) => ({ ...d, title: e.target.value }))
                            }
                            placeholder="Question title"
                            style={inputStyle}
                          />
                        </div>
                        <div>
                          <div style={{ fontSize: '11px', fontWeight: 700, marginBottom: '3px' }}>
                            Difficulty
                          </div>
                          <select
                            aria-label="Difficulty"
                            value={item.data.difficulty}
                            onChange={(e) =>
                              updateItemData(item.localId, (d) => ({
                                ...d,
                                difficulty: e.target.value as FocusChallengeTier | '',
                              }))
                            }
                            style={inputStyle}
                          >
                            <option value="">-- Select --</option>
                            <option value="Easy">Easy</option>
                            <option value="Medium">Medium</option>
                            <option value="Hard">Hard</option>
                          </select>
                        </div>
                        <div>
                          <div style={{ fontSize: '11px', fontWeight: 700, marginBottom: '3px' }}>
                            Domain
                          </div>
                          <input
                            aria-label="Domain"
                            list="aiims-focus-domain-list"
                            value={item.data.domain}
                            onChange={(e) =>
                              updateItemData(item.localId, (d) => ({
                                ...d,
                                domain: e.target.value,
                              }))
                            }
                            placeholder="e.g. Prompt Engineering"
                            style={inputStyle}
                          />
                        </div>
                        <div>
                          <div style={{ fontSize: '11px', fontWeight: 700, marginBottom: '3px' }}>
                            Type
                          </div>
                          <select
                            aria-label="Type"
                            value={item.data.questionType}
                            onChange={(e) =>
                              updateItemData(item.localId, (d) => ({
                                ...d,
                                questionType: e.target.value as 'MCQ' | 'PROMPT',
                              }))
                            }
                            style={inputStyle}
                          >
                            <option value="MCQ">MCQ</option>
                            <option value="PROMPT">PROMPT</option>
                          </select>
                        </div>
                        <div>
                          <div style={{ fontSize: '11px', fontWeight: 700, marginBottom: '3px' }}>
                            Status
                          </div>
                          <select
                            aria-label="Status"
                            value={item.data.status}
                            onChange={(e) =>
                              updateItemData(item.localId, (d) => ({
                                ...d,
                                status: e.target.value as FocusBulkImportEditableQuestion['status'],
                              }))
                            }
                            style={inputStyle}
                          >
                            <option value="DRAFT">DRAFT</option>
                            <option value="APPROVED">APPROVED</option>
                            <option value="PENDING">PENDING</option>
                          </select>
                        </div>
                      </div>

                      <div>
                        <div style={{ fontSize: '11px', fontWeight: 700, marginBottom: '3px' }}>
                          Question Content / Prompt Description
                        </div>
                        <textarea
                          aria-label="Question Content / Prompt Description"
                          rows={2}
                          value={item.data.description}
                          onChange={(e) =>
                            updateItemData(item.localId, (d) => ({
                              ...d,
                              description: e.target.value,
                            }))
                          }
                          placeholder="Full question stem or prompt challenge description..."
                          style={{ ...inputStyle, fontFamily: 'inherit' }}
                        />
                      </div>

                      <div>
                        <div style={{ fontSize: '11px', fontWeight: 700, marginBottom: '3px' }}>
                          Instructions / Scenario (Optional)
                        </div>
                        <input
                          aria-label="Instructions / Scenario (Optional)"
                          value={item.data.instructions}
                          onChange={(e) =>
                            updateItemData(item.localId, (d) => ({
                              ...d,
                              instructions: e.target.value,
                            }))
                          }
                          placeholder="Optional scenario or execution constraints"
                          style={inputStyle}
                        />
                      </div>

                      {item.data.questionType === 'MCQ' ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                            }}
                          >
                            <span style={{ fontSize: '11.5px', fontWeight: 700 }}>
                              MCQ Options (Select radio for Correct Answer)
                            </span>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              icon={<Plus size={12} />}
                              onClick={() =>
                                updateItemData(item.localId, (d) => {
                                  const nextLetter = String.fromCharCode(65 + d.options.length);
                                  return {
                                    ...d,
                                    options: [...d.options, { id: nextLetter, label: '' }],
                                  };
                                })
                              }
                            >
                              Add Option
                            </Button>
                          </div>
                          {item.data.options.map((opt, optIdx) => (
                            <div
                              key={`${opt.id}-${optIdx}`}
                              style={{ display: 'flex', gap: '8px', alignItems: 'center' }}
                            >
                              <input
                                aria-label={`Mark option ${opt.id} as correct`}
                                type="radio"
                                name={`correct-${item.localId}`}
                                checked={
                                  item.data.correctOptionId === opt.id && opt.id.trim() !== ''
                                }
                                onChange={() =>
                                  updateItemData(item.localId, (d) => ({
                                    ...d,
                                    correctOptionId: opt.id,
                                  }))
                                }
                                title="Mark as correct option"
                              />
                              <input
                                aria-label="Option letter"
                                value={opt.id}
                                onChange={(e) => {
                                  const newId = e.target.value.toUpperCase();
                                  updateItemData(item.localId, (d) => {
                                    const wasCorrect = d.correctOptionId === opt.id;
                                    return {
                                      ...d,
                                      options: d.options.map((o, i) =>
                                        i === optIdx ? { ...o, id: newId } : o
                                      ),
                                      correctOptionId: wasCorrect ? newId : d.correctOptionId,
                                    };
                                  });
                                }}
                                style={{
                                  ...inputStyle,
                                  width: '56px',
                                  textAlign: 'center',
                                  fontWeight: 700,
                                }}
                              />
                              <input
                                aria-label={`Option ${opt.id} text...`}
                                value={opt.label}
                                onChange={(e) =>
                                  updateItemData(item.localId, (d) => ({
                                    ...d,
                                    options: d.options.map((o, i) =>
                                      i === optIdx ? { ...o, label: e.target.value } : o
                                    ),
                                  }))
                                }
                                placeholder={`Option ${opt.id} text...`}
                                style={{ ...inputStyle, flex: 1 }}
                              />
                              <button
                                aria-label="Delete"
                                type="button"
                                onClick={() =>
                                  updateItemData(item.localId, (d) => ({
                                    ...d,
                                    options: d.options.filter((_, i) => i !== optIdx),
                                    correctOptionId:
                                      d.correctOptionId === opt.id ? null : d.correctOptionId,
                                  }))
                                }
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
                          ))}
                          <div>
                            <div style={{ fontSize: '11px', fontWeight: 700, marginBottom: '3px' }}>
                              Explanation / Answer Rationale
                            </div>
                            <input
                              aria-label="Explanation / Answer Rationale"
                              value={item.data.explanation}
                              onChange={(e) =>
                                updateItemData(item.localId, (d) => ({
                                  ...d,
                                  explanation: e.target.value,
                                }))
                              }
                              placeholder="Optional for DRAFT; required before Approval"
                              style={inputStyle}
                            />
                          </div>
                        </div>
                      ) : (
                        <div>
                          <div style={{ fontSize: '11px', fontWeight: 700, marginBottom: '3px' }}>
                            Expected Evaluation Criteria (one per line)
                          </div>
                          <textarea
                            aria-label="Expected Evaluation Criteria (one per line)"
                            rows={2}
                            value={item.data.expectedCriteria.join('\n')}
                            onChange={(e) =>
                              updateItemData(item.localId, (d) => ({
                                ...d,
                                expectedCriteria: e.target.value
                                  .split('\n')
                                  .map((line) => line.trim())
                                  .filter(Boolean),
                              }))
                            }
                            placeholder="One criterion per line..."
                            style={{ ...inputStyle, fontFamily: 'inherit' }}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            {editableItems.length === 0 && (
              <div
                style={{
                  padding: '18px',
                  textAlign: 'center',
                  color: 'var(--aiims-text-muted, #64748b)',
                  fontSize: '13px',
                }}
              >
                No questions remain in the preview list. Upload a document or CSV/JSON file above.
              </div>
            )}
          </div>
          <datalist id="aiims-focus-domain-list">
            {CORE_DOMAINS.map((d) => (
              <option key={d} value={d} />
            ))}
          </datalist>
        </Surface>
      )}
    </div>
  );
};
