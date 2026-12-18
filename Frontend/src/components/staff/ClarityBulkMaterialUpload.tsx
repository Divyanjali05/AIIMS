import React, { useRef, useState } from 'react';
import { CheckCircle2, Files, Loader2, XCircle } from 'lucide-react';
import { apiClient } from '../../api/client';
import {
  getMaterialTypeFormatSpec,
  planBulkMaterialUploads,
  titleFromFileName,
  validateClarityMaterialFile,
} from '../../utils/clarityMaterialFormats';

type QuickMaterialType = 'PPT' | 'DOCUMENT' | 'HARDWARE_SPEC' | 'VIDEO';

interface BulkRow {
  key: string;
  name: string;
  pdfCopyName: string | null;
  state: 'queued' | 'uploading' | 'done' | 'failed';
  message?: string;
}

interface ClarityBulkMaterialUploadProps {
  courseId?: string;
  materialType: QuickMaterialType;
  isPublished: boolean;
  /** Called once after the batch, when at least one material was created */
  onFinished: (createdCount: number) => void | Promise<void>;
  /** The server's per-file limit, as reported by the upload endpoint */
  onMaxUploadMb?: (mb: number) => void;
}

/**
 * Picks several files at once and creates one study material per file, in the
 * order the admin selected them. Same-name PDFs become the slide / page view of
 * their PPTX / DOCX / XLSX.
 */
export const ClarityBulkMaterialUpload: React.FC<ClarityBulkMaterialUploadProps> = ({
  courseId,
  materialType,
  isPublished,
  onFinished,
  onMaxUploadMb,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const cancelRef = useRef<AbortController | null>(null);
  const [rows, setRows] = useState<BulkRow[]>([]);
  const [running, setRunning] = useState(false);
  const spec = getMaterialTypeFormatSpec(materialType);

  const patchRow = (key: string, patch: Partial<BulkRow>) =>
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const runBatch = async (files: File[]) => {
    if (!courseId) {
      setRows([{ key: 'none', name: 'Select a course first', pdfCopyName: null, state: 'failed' }]);
      return;
    }
    const plan = planBulkMaterialUploads(files, materialType);
    const planned: BulkRow[] = plan.map((p, i) => ({
      key: `${i}-${p.file.name}`,
      name: p.file.name,
      pdfCopyName: p.pdfCopy?.name ?? null,
      state: 'queued',
    }));
    setRows(planned);
    setRunning(true);
    const controller = new AbortController();
    cancelRef.current = controller;
    let created = 0;

    for (let i = 0; i < plan.length; i += 1) {
      const { file, pdfCopy } = plan[i];
      const key = planned[i].key;
      if (controller.signal.aborted) {
        patchRow(key, { state: 'failed', message: 'Cancelled' });
        continue;
      }
      const invalid =
        validateClarityMaterialFile(file, materialType) ||
        (pdfCopy ? validateClarityMaterialFile(pdfCopy, 'PDF') : null);
      if (invalid) {
        patchRow(key, { state: 'failed', message: invalid });
        continue;
      }
      patchRow(key, { state: 'uploading', message: 'Uploading…' });
      const uploadedKeys: string[] = [];
      try {
        const main = await apiClient.adminUploadClarityMaterialFile(file, courseId, {
          materialType,
          signal: controller.signal,
          onProgress: (pct) => patchRow(key, { message: `Uploading ${pct}%` }),
        });
        if (typeof main?.maxUploadMb === 'number') onMaxUploadMb?.(main.maxUploadMb);
        if (!main?.success || !main.upload) throw new Error('Upload did not return file details.');
        uploadedKeys.push(main.upload.storageKey);

        let copy: { storageKey: string; fileSizeBytes: number } | null = null;
        if (pdfCopy) {
          patchRow(key, { message: 'Uploading PDF copy…' });
          const res = await apiClient.adminUploadClarityMaterialFile(pdfCopy, courseId, {
            materialType,
            signal: controller.signal,
          });
          if (!res?.success || !res.upload) throw new Error('PDF copy upload failed.');
          uploadedKeys.push(res.upload.storageKey);
          copy = { storageKey: res.upload.storageKey, fileSizeBytes: res.upload.fileSizeBytes };
        }

        const result = await apiClient.adminCreateClarityMaterial({
          courseId,
          materialType,
          title: titleFromFileName(file.name) || file.name,
          fileFormat: main.upload.fileFormat,
          storageKey: main.upload.storageKey,
          originalFileName: main.upload.originalFileName,
          mimeType: main.upload.mimeType,
          fileSizeBytes: main.upload.fileSizeBytes,
          uploadedAt: main.upload.uploadedAt,
          isPublished,
          previewStorageKey: copy?.storageKey ?? null,
          previewFileSizeBytes: copy?.fileSizeBytes ?? null,
        });
        if (!result?.success) throw new Error(result?.error || 'Could not save the material.');
        created += 1;
        patchRow(key, {
          state: 'done',
          message: isPublished ? 'Published' : 'Saved as draft',
        });
      } catch (err: unknown) {
        uploadedKeys.forEach((k) => apiClient.adminDeleteUploadedClarityFile(k).catch(() => {}));
        patchRow(key, {
          state: 'failed',
          message: controller.signal.aborted
            ? 'Cancelled'
            : err instanceof Error
              ? err.message
              : 'Upload failed.',
        });
      }
    }

    cancelRef.current = null;
    setRunning(false);
    if (created > 0) await onFinished(created);
  };

  const doneCount = rows.filter((r) => r.state === 'done').length;
  const failedCount = rows.filter((r) => r.state === 'failed').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <button
          type="button"
          disabled={running || !courseId}
          onClick={() => inputRef.current?.click()}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '12px',
            fontWeight: 700,
            padding: '6px 12px',
            borderRadius: '8px',
            border: '1px solid var(--aiims-border-card, #cbd5e1)',
            background: 'var(--aiims-bg-card, #ffffff)',
            color: 'var(--aiims-text-primary, #0f172a)',
            cursor: running || !courseId ? 'not-allowed' : 'pointer',
            opacity: !courseId ? 0.6 : 1,
          }}
        >
          <Files size={14} aria-hidden="true" />
          Upload several files at once
        </button>
        {running && (
          <button
            type="button"
            onClick={() => cancelRef.current?.abort()}
            style={{
              fontSize: '12px',
              fontWeight: 700,
              border: 'none',
              background: 'none',
              color: 'var(--aiims-token-coral-accent, #dc2626)',
              cursor: 'pointer',
            }}
          >
            Cancel
          </button>
        )}
        <span style={{ fontSize: '11px', color: 'var(--aiims-text-muted, #64748b)' }}>
          Each file becomes its own material ({spec.label}). A PDF with the same name as a
          PPTX/DOCX/XLSX is used as its slide view.
        </span>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={spec.accept}
          aria-label="Upload several study material files"
          style={{ display: 'none' }}
          onChange={(e) => {
            const files = Array.from(e.target.files || []);
            if (inputRef.current) inputRef.current.value = '';
            if (files.length) void runBatch(files);
          }}
        />
      </div>

      {rows.length > 0 && (
        <div
          role="status"
          aria-live="polite"
          style={{
            border: '1px solid var(--aiims-border-card, #e2e8f0)',
            borderRadius: '10px',
            maxHeight: '220px',
            overflowY: 'auto',
            background: 'var(--aiims-bg-card-subtle, #f8fafc)',
          }}
        >
          <div
            style={{
              fontSize: '11px',
              fontWeight: 700,
              padding: '6px 10px',
              color: 'var(--aiims-text-secondary, #475569)',
              borderBottom: '1px solid var(--aiims-border-card, #e2e8f0)',
            }}
          >
            {running ? 'Uploading…' : 'Finished'} · {doneCount} of {rows.length} added
            {failedCount > 0 ? ` · ${failedCount} failed` : ''}
          </div>
          {rows.map((r) => (
            <div
              key={r.key}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '8px',
                padding: '6px 10px',
                fontSize: '12px',
                color: 'var(--aiims-text-primary, #0f172a)',
              }}
            >
              <span style={{ flexShrink: 0, marginTop: '1px', display: 'inline-flex' }}>
                {r.state === 'done' ? (
                  <CheckCircle2
                    size={14}
                    style={{ color: 'var(--aiims-tint-emerald-text, #047857)' }}
                  />
                ) : r.state === 'failed' ? (
                  <XCircle
                    size={14}
                    style={{ color: 'var(--aiims-token-coral-accent, #dc2626)' }}
                  />
                ) : (
                  <Loader2 size={14} style={{ color: 'var(--aiims-text-muted, #64748b)' }} />
                )}
              </span>
              <span style={{ minWidth: 0, flex: 1 }}>
                <span style={{ fontWeight: 600, wordBreak: 'break-word' }}>{r.name}</span>
                {r.pdfCopyName && (
                  <span style={{ color: 'var(--aiims-text-muted, #64748b)' }}>
                    {' '}
                    + PDF copy {r.pdfCopyName}
                  </span>
                )}
                {r.message && (
                  <span
                    style={{
                      display: 'block',
                      fontSize: '11px',
                      color:
                        r.state === 'failed'
                          ? 'var(--aiims-token-coral-accent, #dc2626)'
                          : 'var(--aiims-text-secondary, #475569)',
                    }}
                  >
                    {r.message}
                  </span>
                )}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
