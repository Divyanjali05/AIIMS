import React, { useState } from 'react';
import {
  Upload,
  Download,
  Eye,
  CheckCircle2,
  AlertCircle,
  FileSpreadsheet,
  FileJson,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { FocusBulkImportPreviewResponse, FocusChallengeTier } from '../../types';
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

export const AdminFocusBulkImportView: React.FC<AdminFocusBulkImportViewProps> = ({
  availableSets,
  onImported,
}) => {
  const [format, setFormat] = useState<'csv' | 'json'>('csv');
  const [rawContent, setRawContent] = useState('');
  const [targetSetId, setTargetSetId] = useState('');
  const [preview, setPreview] = useState<FocusBulkImportPreviewResponse | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [importSummary, setImportSummary] = useState<{
    insertedCount: number;
    skippedInvalidCount: number;
    skippedDuplicateCount: number;
    attachedToSetCount: number;
  } | null>(null);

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

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.name.toLowerCase().endsWith('.json')) {
      setFormat('json');
    } else if (file.name.toLowerCase().endsWith('.csv')) {
      setFormat('csv');
    }
    const reader = new FileReader();
    reader.onload = () => {
      setRawContent(String(reader.result || ''));
      setPreview(null);
      setImportSummary(null);
    };
    reader.readAsText(file);
  };

  const handlePreview = async () => {
    setErrorMsg(null);
    setImportSummary(null);
    if (!rawContent.trim()) {
      setErrorMsg('Please upload a CSV/JSON file or paste content to preview.');
      return;
    }
    setLoadingPreview(true);
    try {
      const res = await apiClient.adminPreviewFocusImport({
        format,
        content: rawContent,
      });
      if (res?.success) {
        setPreview(res);
      } else {
        setPreview(null);
        setErrorMsg(res?.error || 'Failed to validate import payload.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Preview request failed.');
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!preview || preview.validCount === 0) return;
    setErrorMsg(null);
    setConfirming(true);
    try {
      const res = await apiClient.adminConfirmFocusImport({
        format,
        content: rawContent,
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
              Bulk Focus Question Import (CSV / JSON)
            </h3>
            <p
              style={{
                margin: '4px 0 0',
                fontSize: '13px',
                color: 'var(--aiims-text-secondary, #64748b)',
              }}
            >
              Validate rows, detect duplicates against PostgreSQL, inspect errors cleanly, and
              insert verified questions inside a single atomic transaction.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <Button
              variant="outline"
              size="sm"
              icon={<Download size={14} />}
              onClick={() => handleDownloadTemplate('csv')}
            >
              Download CSV Template
            </Button>
            <Button
              variant="outline"
              size="sm"
              icon={<FileJson size={14} />}
              onClick={() => handleDownloadTemplate('json')}
            >
              Download JSON Template
            </Button>
          </div>
        </div>

        {errorMsg && (
          <div
            style={{
              marginTop: '12px',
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

        {importSummary && (
          <div
            style={{
              marginTop: '12px',
              padding: '12px 14px',
              borderRadius: '8px',
              backgroundColor: '#dcfce7',
              color: '#166534',
              fontSize: '13px',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              flexWrap: 'wrap',
            }}
          >
            <CheckCircle2 size={16} />
            <strong>Transaction Complete:</strong>
            <span>Inserted: {importSummary.insertedCount}</span> ·
            <span>Invalid Skipped: {importSummary.skippedInvalidCount}</span> ·
            <span>Duplicates Skipped: {importSummary.skippedDuplicateCount}</span> ·
            <span>Mapped to Target Set: {importSummary.attachedToSetCount}</span>
          </div>
        )}

        <div
          style={{
            marginTop: '14px',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: '12px',
          }}
        >
          <div>
            <label
              style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}
            >
              Import Format
            </label>
            <div style={{ display: 'flex', gap: '8px' }}>
              <Button
                type="button"
                variant={format === 'csv' ? 'primary' : 'outline'}
                size="sm"
                icon={<FileSpreadsheet size={14} />}
                onClick={() => {
                  setFormat('csv');
                  setPreview(null);
                }}
              >
                CSV
              </Button>
              <Button
                type="button"
                variant={format === 'json' ? 'primary' : 'outline'}
                size="sm"
                icon={<FileJson size={14} />}
                onClick={() => {
                  setFormat('json');
                  setPreview(null);
                }}
              >
                JSON
              </Button>
            </div>
          </div>

          <div>
            <label
              style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}
            >
              Upload File (.csv / .json)
            </label>
            <input
              type="file"
              accept=".csv,.json,text/csv,application/json"
              onChange={handleFileUpload}
              style={{ fontSize: '12.5px' }}
            />
          </div>

          <div>
            <label
              style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}
            >
              Optional Target Draft Set
            </label>
            <select
              value={targetSetId}
              onChange={(e) => setTargetSetId(e.target.value)}
              style={{
                width: '100%',
                padding: '8px 10px',
                borderRadius: '8px',
                border: '1px solid var(--aiims-border-card, #cbd5e1)',
                backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                color: 'var(--aiims-text-heading, #0f172a)',
                fontSize: '12.5px',
              }}
            >
              <option value="">Import to Focus Question Bank Only</option>
              {availableSets.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.difficulty} · #{s.setNumber} — {s.title} ({s.questionCount}/10)
                </option>
              ))}
            </select>
          </div>
        </div>

        <div style={{ marginTop: '12px' }}>
          <label
            style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}
          >
            CSV or JSON Content
          </label>
          <textarea
            rows={7}
            placeholder={
              format === 'csv'
                ? 'title,description,instructions,difficulty,domain,questionType,options,correctOption,explanation,expectedCriteria,status'
                : '[{"title":"...","description":"...","difficulty":"Easy","domain":"Prompt Engineering","questionType":"MCQ",...}]'
            }
            value={rawContent}
            onChange={(e) => {
              setRawContent(e.target.value);
              setPreview(null);
            }}
            style={{
              width: '100%',
              padding: '10px 12px',
              borderRadius: '8px',
              border: '1px solid var(--aiims-border-card, #cbd5e1)',
              backgroundColor: 'var(--aiims-bg-card, #ffffff)',
              color: 'var(--aiims-text-heading, #0f172a)',
              fontFamily: 'monospace',
              fontSize: '12px',
              boxSizing: 'border-box',
            }}
          />
        </div>

        <div
          style={{ marginTop: '12px', display: 'flex', gap: '10px', justifyContent: 'flex-end' }}
        >
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={loadingPreview || !rawContent.trim()}
            onClick={handlePreview}
            icon={<Eye size={14} />}
          >
            {loadingPreview ? 'Validating...' : 'Validate & Preview Import'}
          </Button>
          {preview && (
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={confirming || preview.validCount === 0}
              onClick={handleConfirmImport}
              icon={<Upload size={14} />}
            >
              {confirming ? 'Importing...' : `Confirm Import (${preview.validCount} Valid Rows)`}
            </Button>
          )}
        </div>
      </Surface>

      {preview && (
        <Surface variant="bordered" radius="lg" padding="lg">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '10px',
              marginBottom: '12px',
            }}
          >
            <h4 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>
              Import Validation Preview ({preview.totalRows} rows scanned)
            </h4>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <Badge variant="success" size="sm">
                Valid: {preview.validCount}
              </Badge>
              <Badge variant="warning" size="sm">
                Duplicates: {preview.duplicateCount}
              </Badge>
              <Badge variant="coral" size="sm">
                Invalid: {preview.invalidCount}
              </Badge>
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px' }}>
              <thead>
                <tr
                  style={{
                    borderBottom: '1px solid var(--aiims-border-card, #e2e8f0)',
                    textAlign: 'left',
                  }}
                >
                  <th style={{ padding: '8px' }}>Row</th>
                  <th style={{ padding: '8px' }}>Validation</th>
                  <th style={{ padding: '8px' }}>Title</th>
                  <th style={{ padding: '8px' }}>Difficulty / Domain</th>
                  <th style={{ padding: '8px' }}>Type / Status</th>
                  <th style={{ padding: '8px' }}>Report / Errors</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr
                    key={r.rowNumber}
                    style={{
                      borderBottom: '1px solid var(--aiims-border-card, #e2e8f0)',
                      backgroundColor:
                        r.status === 'INVALID'
                          ? 'rgba(239, 68, 68, 0.05)'
                          : r.status === 'DUPLICATE'
                            ? 'rgba(245, 158, 11, 0.05)'
                            : 'transparent',
                    }}
                  >
                    <td style={{ padding: '8px', fontWeight: 700 }}>#{r.rowNumber}</td>
                    <td style={{ padding: '8px' }}>
                      <Badge
                        variant={
                          r.status === 'VALID'
                            ? 'success'
                            : r.status === 'DUPLICATE'
                              ? 'warning'
                              : 'coral'
                        }
                        size="sm"
                      >
                        {r.status}
                      </Badge>
                    </td>
                    <td style={{ padding: '8px', fontWeight: 600 }}>{r.title}</td>
                    <td style={{ padding: '8px' }}>
                      {r.difficulty} · {r.domain}
                    </td>
                    <td style={{ padding: '8px' }}>
                      {r.questionType} · {r.targetStatus}
                    </td>
                    <td
                      style={{ padding: '8px', color: r.errors.length > 0 ? '#b91c1c' : '#15803d' }}
                    >
                      {r.errors.length > 0 ? r.errors.join(' ') : 'Ready for DB insertion'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Surface>
      )}
    </div>
  );
};
