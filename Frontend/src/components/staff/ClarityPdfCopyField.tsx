import React, { useRef, useState } from 'react';
import { FileText, X } from 'lucide-react';
import { apiClient } from '../../api/client';
import { validateClarityMaterialFile } from '../../utils/clarityMaterialFormats';

export interface ClarityPdfCopy {
  storageKey: string;
  originalFileName: string;
  fileSizeBytes: number;
}

interface ClarityPdfCopyFieldProps {
  courseId?: string;
  materialType: string;
  /** The PDF copy that is attached now, or null */
  value: ClarityPdfCopy | null;
  /** True when the saved material already has a PDF copy that `value` hasn't replaced */
  hasSavedCopy?: boolean;
  onChange: (next: ClarityPdfCopy | null) => void;
  onBusyChange?: (busy: boolean) => void;
}

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Optional PDF copy of a PPTX / DOCX / XLSX material. Students see the PDF as
 * slides or pages; the original file stays as the download.
 */
export const ClarityPdfCopyField: React.FC<ClarityPdfCopyFieldProps> = ({
  courseId,
  materialType,
  value,
  hasSavedCopy = false,
  onChange,
  onBusyChange,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleFile = async (file: File) => {
    setError(null);
    const invalid = validateClarityMaterialFile(file, 'PDF');
    if (invalid) {
      setError(invalid);
      return;
    }
    setProgress(0);
    onBusyChange?.(true);
    try {
      const res = await apiClient.adminUploadClarityMaterialFile(file, courseId, {
        materialType,
        onProgress: (pct) => setProgress(pct),
      });
      if (!res?.success || !res.upload) throw new Error('Upload did not return file details.');
      onChange({
        storageKey: res.upload.storageKey,
        originalFileName: res.upload.originalFileName,
        fileSizeBytes: res.upload.fileSizeBytes,
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'PDF copy upload failed.');
    } finally {
      setProgress(null);
      onBusyChange?.(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const status = value
    ? `${value.originalFileName} · ${formatSize(value.fileSizeBytes)}`
    : hasSavedCopy
      ? 'A PDF copy is attached'
      : 'No PDF copy: students can only download this file';

  return (
    <div
      style={{
        border: '1px dashed var(--aiims-border-card, #cbd5e1)',
        borderRadius: '10px',
        padding: '10px 12px',
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
        background: 'var(--aiims-bg-card-subtle, #f8fafc)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <FileText
          size={15}
          aria-hidden="true"
          style={{ color: 'var(--aiims-text-muted, #64748b)' }}
        />
        <div style={{ flex: '1 1 180px', minWidth: 0 }}>
          <div
            style={{
              fontSize: '12px',
              fontWeight: 700,
              color: 'var(--aiims-text-primary, #0f172a)',
            }}
          >
            PDF copy for slide / page view (optional)
          </div>
          <div
            style={{
              fontSize: '11px',
              color: 'var(--aiims-text-secondary, #475569)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {progress !== null ? `Uploading PDF copy (${progress}%)…` : status}
          </div>
        </div>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={progress !== null}
          style={{
            fontSize: '12px',
            fontWeight: 700,
            padding: '5px 10px',
            borderRadius: '8px',
            border: '1px solid var(--aiims-border-card, #cbd5e1)',
            background: 'var(--aiims-bg-card, #ffffff)',
            color: 'var(--aiims-text-primary, #0f172a)',
            cursor: progress !== null ? 'wait' : 'pointer',
          }}
        >
          {value || hasSavedCopy ? 'Replace PDF' : 'Add PDF'}
        </button>
        {(value || hasSavedCopy) && progress === null && (
          <button
            type="button"
            aria-label="Remove PDF copy"
            title="Remove PDF copy"
            onClick={() => {
              if (value) apiClient.adminDeleteUploadedClarityFile(value.storageKey).catch(() => {});
              onChange(null);
            }}
            style={{
              border: 'none',
              background: 'none',
              cursor: 'pointer',
              color: 'var(--aiims-text-muted, #64748b)',
              display: 'inline-flex',
            }}
          >
            <X size={15} />
          </button>
        )}
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,application/pdf"
          aria-label="PDF copy for slide or page view"
          style={{ display: 'none' }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(file);
          }}
        />
      </div>
      <div style={{ fontSize: '11px', color: 'var(--aiims-text-muted, #64748b)' }}>
        Export the file as PDF (File › Save as › PDF) and add it here so students can flip through
        it in the viewer.
      </div>
      {error && (
        <div
          role="alert"
          style={{ fontSize: '12px', color: 'var(--aiims-token-coral-accent, #dc2626)' }}
        >
          {error}
        </div>
      )}
    </div>
  );
};
