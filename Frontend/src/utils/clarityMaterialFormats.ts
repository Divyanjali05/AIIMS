export type ClarityQuickMaterialType = 'PPT' | 'DOCUMENT' | 'HARDWARE_SPEC' | 'VIDEO';
export type ClarityWorkflowMaterialType =
  'PDF' | 'PPT' | 'DOC' | 'NOTES' | 'SUMMARY' | 'LINK' | 'VIDEO' | 'DOCUMENT' | 'HARDWARE_SPEC';

export const MAX_CLARITY_MATERIAL_UPLOAD_MB = 25;
export const MAX_CLARITY_MATERIAL_UPLOAD_BYTES = MAX_CLARITY_MATERIAL_UPLOAD_MB * 1024 * 1024;

export interface MaterialFormatSpec {
  extensions: string[];
  accept: string;
  label: string;
  defaultFormat: string;
  note?: string;
}

const MIME_MAP: Record<string, string[]> = {
  '.pdf': ['application/pdf'],
  '.doc': ['application/msword', 'application/vnd.ms-word'],
  '.docx': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  '.ppt': ['application/vnd.ms-powerpoint'],
  '.pptx': ['application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  '.txt': ['text/plain'],
  '.csv': ['text/csv', 'application/csv', 'text/plain', 'application/vnd.ms-excel'],
  '.xlsx': ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  '.xls': ['application/vnd.ms-excel'],
  '.mp4': ['video/mp4'],
  '.webm': ['video/webm'],
};

const MATERIAL_SPECS: Record<string, MaterialFormatSpec> = {
  PPT: {
    extensions: ['.ppt', '.pptx', '.pdf'],
    accept: '.ppt,.pptx,.pdf',
    label: 'PPT, PPTX, PDF',
    defaultFormat: 'PPTX',
  },
  DOCUMENT: {
    extensions: ['.pdf', '.doc', '.docx', '.txt'],
    accept: '.pdf,.doc,.docx,.txt',
    label: 'PDF, DOC, DOCX, TXT',
    defaultFormat: 'PDF',
  },
  HARDWARE_SPEC: {
    extensions: ['.pdf', '.doc', '.docx', '.ppt', '.pptx', '.csv', '.xls', '.xlsx'],
    accept: '.pdf,.doc,.docx,.ppt,.pptx,.csv,.xls,.xlsx',
    label: 'PDF, DOC, DOCX, PPT, PPTX, CSV, XLS, XLSX',
    defaultFormat: 'PDF',
  },
  VIDEO: {
    extensions: ['.mp4', '.webm'],
    accept: '.mp4,.webm',
    label: 'MP4, WebM',
    defaultFormat: 'MP4',
    note: 'Direct uploads support MP4/WebM up to 25 MB as stored session files. MOV and adaptive/HD video streaming are not supported by local document storage — use External / Resource URL for hosted videos.',
  },
  PDF: {
    extensions: ['.pdf'],
    accept: '.pdf',
    label: 'PDF',
    defaultFormat: 'PDF',
  },
  DOC: {
    extensions: ['.doc', '.docx', '.pdf', '.txt'],
    accept: '.doc,.docx,.pdf,.txt',
    label: 'DOC, DOCX, PDF, TXT',
    defaultFormat: 'DOCX',
  },
  NOTES: {
    extensions: ['.pdf', '.doc', '.docx', '.txt'],
    accept: '.pdf,.doc,.docx,.txt',
    label: 'PDF, DOC, DOCX, TXT',
    defaultFormat: 'TXT',
  },
  SUMMARY: {
    extensions: ['.pdf', '.doc', '.docx', '.txt'],
    accept: '.pdf,.doc,.docx,.txt',
    label: 'PDF, DOC, DOCX, TXT',
    defaultFormat: 'PDF',
  },
  LINK: {
    extensions: ['.pdf', '.doc', '.docx', '.txt'],
    accept: '.pdf,.doc,.docx,.txt',
    label: 'External URL recommended (or PDF, DOC, DOCX, TXT)',
    defaultFormat: 'PDF',
  },
};

export function getMaterialTypeFormatSpec(materialType: string): MaterialFormatSpec {
  const key = String(materialType || 'DOCUMENT')
    .trim()
    .toUpperCase();
  return MATERIAL_SPECS[key] || MATERIAL_SPECS.DOCUMENT;
}

export function isUploadFormatCompatibleWithType(
  materialType: string,
  fileNameOrFormat: string
): boolean {
  const spec = getMaterialTypeFormatSpec(materialType);
  const raw = String(fileNameOrFormat || '')
    .trim()
    .toLowerCase();
  if (!raw) return false;
  const dotIdx = raw.lastIndexOf('.');
  const ext = dotIdx >= 0 ? raw.slice(dotIdx) : `.${raw}`;
  return spec.extensions.includes(ext);
}

export function validateClarityMaterialFile(
  file: Pick<File, 'name' | 'size' | 'type'>,
  materialType: string
): string | null {
  const spec = getMaterialTypeFormatSpec(materialType);
  const dotIdx = file.name.lastIndexOf('.');
  const ext = dotIdx >= 0 ? file.name.slice(dotIdx).toLowerCase() : '';

  if (!ext || !spec.extensions.includes(ext)) {
    if (ext === '.mov' && materialType.toUpperCase() === 'VIDEO') {
      return 'MOV files are not supported end-to-end. Please upload MP4 or WebM (max 25 MB), or provide a hosted External / Resource URL.';
    }
    return `Unsupported file format "${ext || 'unknown'}" for selected material type. Allowed formats: ${spec.label}.`;
  }

  const allowedMimes = MIME_MAP[ext] || [];
  const cleanMime = String(file.type || '')
    .split(';')[0]
    .trim()
    .toLowerCase();

  // Browsers sometimes report empty MIME type for .csv/.txt/.pptx on Windows; allow empty MIME on client
  // and let the backend perform authoritative magic-byte / UTF-8 text validation.
  if (cleanMime && !allowedMimes.includes(cleanMime)) {
    return `Unsupported or mismatched file MIME type "${cleanMime}" for ${ext.toUpperCase()}.`;
  }

  if (file.size <= 0) {
    return 'Selected file is empty (0 bytes).';
  }
  if (file.size > MAX_CLARITY_MATERIAL_UPLOAD_BYTES) {
    return `File "${file.name}" (${(file.size / (1024 * 1024)).toFixed(2)} MB) exceeds the ${MAX_CLARITY_MATERIAL_UPLOAD_MB} MB limit.`;
  }

  return null;
}

const PDF_COPY_TYPES = new Set(['PPT', 'DOCUMENT', 'HARDWARE_SPEC', 'DOC']);
const PDF_COPY_FORMATS = new Set(['PPT', 'PPTX', 'DOC', 'DOCX', 'XLS', 'XLSX']);

/**
 * Office files can't be drawn in the browser, so the admin may attach a PDF copy
 * that the student viewer shows as slides / pages.
 */
export function canHavePdfCopy(materialType: string, fileFormat?: string | null): boolean {
  const type = String(materialType || '').toUpperCase();
  const format = String(fileFormat || '')
    .replace(/^\./, '')
    .toUpperCase();
  return PDF_COPY_TYPES.has(type) && PDF_COPY_FORMATS.has(format);
}

export function fileExtension(name: string): string {
  const dotIdx = name.lastIndexOf('.');
  return dotIdx >= 0 ? name.slice(dotIdx + 1).toLowerCase() : '';
}

export function titleFromFileName(name: string): string {
  return name
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface BulkUploadPlanItem<T extends Pick<File, 'name'>> {
  file: T;
  /** A PDF with the same base name, used as the slide / page view of an Office file */
  pdfCopy: T | null;
}

/**
 * Turns a multi-file selection into one material per file. A PDF whose base name
 * matches a PPT/PPTX/DOC/DOCX/XLS/XLSX in the same selection becomes that file's
 * PDF copy instead of a separate material.
 */
export function planBulkMaterialUploads<T extends Pick<File, 'name'>>(
  files: T[],
  materialType: string
): BulkUploadPlanItem<T>[] {
  const baseName = (f: T) =>
    f.name
      .replace(/\.[^.]+$/, '')
      .trim()
      .toLowerCase();
  const pdfsByBase = new Map<string, T>();
  for (const f of files) {
    if (fileExtension(f.name) === 'pdf' && !pdfsByBase.has(baseName(f))) {
      pdfsByBase.set(baseName(f), f);
    }
  }
  const usedPdfs = new Set<T>();
  const plan: BulkUploadPlanItem<T>[] = [];
  for (const f of files) {
    if (fileExtension(f.name) === 'pdf') continue;
    const copy = canHavePdfCopy(materialType, fileExtension(f.name))
      ? pdfsByBase.get(baseName(f)) || null
      : null;
    if (copy) usedPdfs.add(copy);
    plan.push({ file: f, pdfCopy: copy });
  }
  for (const f of files) {
    if (fileExtension(f.name) === 'pdf' && !usedPdfs.has(f)) {
      plan.push({ file: f, pdfCopy: null });
    }
  }
  // keep the admin's selection order
  const order = new Map(files.map((f, i) => [f, i]));
  return plan.sort((a, b) => (order.get(a.file) ?? 0) - (order.get(b.file) ?? 0));
}
