/**
 * clarityMaterialStorage.service.ts
 * ============================================================================
 * Secure persistent file storage & validation for Clarity Course Study Materials.
 *
 * Implements:
 * 1. Whitelist validation for extensions (.pdf, .doc, .docx, .ppt, .pptx),
 *    canonical MIME types, and binary magic-byte signatures.
 * 2. Configurable maximum upload size (MAX_CLARITY_MATERIAL_UPLOAD_MB, default 25 MB; at most
 *    4 MB when files are kept in the database, because of Vercel's request size limit).
 * 3. Path traversal prevention (CWE-22) with UUID-prefixed safe storage keys.
 * 4. Persistent configurable storage directory (CLARITY_UPLOADS_DIR, defaulting to
 *    Backend/uploads/clarity-materials — never ephemeral /tmp), or the clarity_material_files
 *    table in Postgres (CLARITY_STORAGE_MODE=database, the default on Vercel).
 * 5. Binary-safe RFC 7578 multipart/form-data single-file extraction without
 *    extra external dependencies.
 * ============================================================================
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { prisma } from '../config/prisma';

/** Where uploaded bytes live: a folder on disk, or Postgres for hosts without a lasting disk. */
export type ClarityStorageMode = 'database' | 'disk';

/** Vercel rejects request bodies over 4.5 MB, so uploads kept in the database stay below that. */
export const DATABASE_MODE_MAX_UPLOAD_MB = 4;

export type StoredClarityFileContent = { data: Buffer } | { path: string };

export type AllowedClarityFileExt =
  | '.pdf'
  | '.doc'
  | '.docx'
  | '.ppt'
  | '.pptx'
  | '.txt'
  | '.csv'
  | '.xls'
  | '.xlsx'
  | '.mp4'
  | '.webm';

export type AllowedClarityFileFormat =
  'PDF' | 'DOC' | 'DOCX' | 'PPT' | 'PPTX' | 'TXT' | 'CSV' | 'XLS' | 'XLSX' | 'MP4' | 'WEBM';

interface FormatRule {
  ext: AllowedClarityFileExt;
  fileFormat: AllowedClarityFileFormat;
  mimeTypes: string[];
  magicKind: 'PDF' | 'OLE2' | 'ZIP' | 'TEXT' | 'MP4' | 'WEBM';
}

const FORMAT_RULES: Record<AllowedClarityFileExt, FormatRule> = {
  '.pdf': {
    ext: '.pdf',
    fileFormat: 'PDF',
    mimeTypes: ['application/pdf'],
    magicKind: 'PDF',
  },
  '.doc': {
    ext: '.doc',
    fileFormat: 'DOC',
    mimeTypes: ['application/msword', 'application/vnd.ms-word'],
    magicKind: 'OLE2',
  },
  '.docx': {
    ext: '.docx',
    fileFormat: 'DOCX',
    mimeTypes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    magicKind: 'ZIP',
  },
  '.ppt': {
    ext: '.ppt',
    fileFormat: 'PPT',
    mimeTypes: ['application/vnd.ms-powerpoint'],
    magicKind: 'OLE2',
  },
  '.pptx': {
    ext: '.pptx',
    fileFormat: 'PPTX',
    mimeTypes: ['application/vnd.openxmlformats-officedocument.presentationml.presentation'],
    magicKind: 'ZIP',
  },
  '.txt': {
    ext: '.txt',
    fileFormat: 'TXT',
    mimeTypes: ['text/plain'],
    magicKind: 'TEXT',
  },
  '.csv': {
    ext: '.csv',
    fileFormat: 'CSV',
    mimeTypes: ['text/csv', 'application/csv', 'text/plain', 'application/vnd.ms-excel'],
    magicKind: 'TEXT',
  },
  '.xls': {
    ext: '.xls',
    fileFormat: 'XLS',
    mimeTypes: ['application/vnd.ms-excel'],
    magicKind: 'OLE2',
  },
  '.xlsx': {
    ext: '.xlsx',
    fileFormat: 'XLSX',
    mimeTypes: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    magicKind: 'ZIP',
  },
  '.mp4': {
    ext: '.mp4',
    fileFormat: 'MP4',
    mimeTypes: ['video/mp4'],
    magicKind: 'MP4',
  },
  '.webm': {
    ext: '.webm',
    fileFormat: 'WEBM',
    mimeTypes: ['video/webm'],
    magicKind: 'WEBM',
  },
};

export const MATERIAL_TYPE_ALLOWED_EXTENSIONS: Record<string, AllowedClarityFileExt[]> = {
  PPT: ['.ppt', '.pptx', '.pdf'],
  DOCUMENT: ['.pdf', '.doc', '.docx', '.txt'],
  HARDWARE_SPEC: ['.pdf', '.doc', '.docx', '.ppt', '.pptx', '.csv', '.xls', '.xlsx'],
  VIDEO: ['.mp4', '.webm'],
  PDF: ['.pdf'],
  DOC: ['.doc', '.docx', '.pdf', '.txt'],
  NOTES: ['.pdf', '.doc', '.docx', '.txt'],
  SUMMARY: ['.pdf', '.doc', '.docx', '.txt'],
};

const MATERIAL_TYPE_FORMAT_LABELS: Record<string, string> = {
  PPT: 'PPT, PPTX, PDF',
  DOCUMENT: 'PDF, DOC, DOCX, TXT',
  HARDWARE_SPEC: 'PDF, DOC, DOCX, PPT, PPTX, CSV, XLS, XLSX',
  VIDEO: 'MP4, WebM',
  PDF: 'PDF',
  DOC: 'DOC, DOCX, PDF, TXT',
  NOTES: 'PDF, DOC, DOCX, TXT',
  SUMMARY: 'PDF, DOC, DOCX, TXT',
};

export const ALLOWED_CLARITY_MIME_TYPES = new Set<string>(
  Object.values(FORMAT_RULES).flatMap((r) => r.mimeTypes)
);

export const ALLOWED_CLARITY_EXTENSIONS = new Set<string>(Object.keys(FORMAT_RULES));

export interface StoredClarityMaterialFile {
  storageKey: string;
  originalFileName: string;
  fileFormat: AllowedClarityFileFormat;
  mimeType: string;
  fileSizeBytes: number;
  uploadedAt: string;
}

export interface ParsedMultipartUpload {
  file: {
    fieldName: string;
    originalFileName: string;
    mimeType: string;
    buffer: Buffer;
  };
  fields: Record<string, string>;
}

const PDF_MAGIC = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
const OLE2_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const ZIP_MAGIC_LOCAL = Buffer.from([0x50, 0x4b, 0x03, 0x04]); // PK\x03\x04
const ZIP_MAGIC_EMPTY = Buffer.from([0x50, 0x4b, 0x05, 0x06]); // PK\x05\x06
const WEBM_MAGIC = Buffer.from([0x1a, 0x45, 0xdf, 0xa3]); // EBML header for WebM/Matroska

export class ClarityMaterialStorageService {
  /**
   * Resolves configurable max upload size in MB (default 25 MB).
   */
  public static getMaxUploadMb(): number {
    const raw = Number(process.env.MAX_CLARITY_MATERIAL_UPLOAD_MB || 25);
    const configured = !Number.isFinite(raw) || raw <= 0 ? 25 : Math.min(200, raw);
    return this.getStorageMode() === 'database'
      ? Math.min(configured, DATABASE_MODE_MAX_UPLOAD_MB)
      : configured;
  }

  /**
   * CLARITY_STORAGE_MODE picks the store. Without it, Vercel uses the database (its functions have
   * no lasting disk) and every other host uses the uploads folder.
   */
  public static getStorageMode(): ClarityStorageMode {
    const raw = String(process.env.CLARITY_STORAGE_MODE || '')
      .trim()
      .toLowerCase();
    if (raw === 'database' || raw === 'disk') return raw;
    return process.env.VERCEL ? 'database' : 'disk';
  }

  /**
   * Resolves configurable max upload size in bytes (default 25 MB).
   */
  public static getMaxUploadBytes(): number {
    return Math.round(this.getMaxUploadMb() * 1024 * 1024);
  }

  /**
   * Returns persistent local/volume directory root for Clarity course files.
   */
  public static getStorageRoot(): string {
    const configured = String(process.env.CLARITY_UPLOADS_DIR || '').trim();
    if (configured) {
      return path.resolve(configured);
    }
    return path.resolve(__dirname, '../../uploads/clarity-materials');
  }

  /**
   * Sanitizes user-supplied display filename while preserving its validated extension.
   */
  public static sanitizeDisplayFileName(
    rawName: string,
    fallbackExt?: AllowedClarityFileExt
  ): string {
    const normalized = String(rawName || '').replace(/\\/g, '/');
    const base = path.basename(normalized).trim();
    const cleaned = base
      .replace(/[\r\n\0<>:"/\\|?*]+/g, '_')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned && cleaned !== '.' && cleaned !== '..') {
      return cleaned.slice(0, 180);
    }
    return `study-material${fallbackExt || '.pdf'}`;
  }

  /**
   * Checks whether a given file format/extension is valid for a Clarity materialType.
   */
  public static isFormatAllowedForMaterialType(
    materialType: string,
    fileFormatOrExt: string
  ): boolean {
    const typeKey = String(materialType || '')
      .trim()
      .toUpperCase();
    const allowed = MATERIAL_TYPE_ALLOWED_EXTENSIONS[typeKey];
    if (!allowed) return true;
    const raw = String(fileFormatOrExt || '')
      .trim()
      .toLowerCase();
    const ext = raw.startsWith('.') ? raw : `.${raw.replace(/^.*\./, '')}`;
    return allowed.includes(ext as AllowedClarityFileExt);
  }

  /**
   * Extracts and validates extension + MIME + magic bytes + file size (+ optional materialType).
   */
  public static validateFile(params: {
    originalFileName: string;
    mimeType: string;
    buffer: Buffer;
    materialType?: string;
  }): {
    valid: boolean;
    error?: string;
    code?: string;
    status?: number;
    ext?: AllowedClarityFileExt;
    fileFormat?: AllowedClarityFileFormat;
    canonicalMimeType?: string;
  } {
    const { originalFileName, mimeType, buffer, materialType } = params;
    const maxBytes = this.getMaxUploadBytes();
    const maxMb = this.getMaxUploadMb();

    if (!Buffer.isBuffer(buffer) || buffer.length <= 0) {
      return {
        valid: false,
        error: 'Uploaded file is empty (0 bytes). Please choose a valid document or presentation.',
        code: 'EMPTY_FILE',
        status: 400,
      };
    }

    if (buffer.length > maxBytes) {
      return {
        valid: false,
        error: `File size (${(buffer.length / (1024 * 1024)).toFixed(2)} MB) exceeds the ${maxMb} MB maximum upload limit.`,
        code: 'FILE_TOO_LARGE',
        status: 413,
      };
    }

    const baseName = path.basename(String(originalFileName || '').replace(/\\/g, '/')).trim();
    const ext = path.extname(baseName).toLowerCase() as AllowedClarityFileExt;
    const rule = FORMAT_RULES[ext];
    if (!rule) {
      return {
        valid: false,
        error: `Unsupported file extension "${ext || '(none)'}". Allowed formats: PDF (.pdf), Word (.doc, .docx), PowerPoint (.ppt, .pptx), Text (.txt), CSV (.csv), Excel (.xls, .xlsx), Video (.mp4, .webm).`,
        code: 'UNSUPPORTED_FILE_TYPE',
        status: 400,
      };
    }

    if (materialType) {
      const typeKey = String(materialType).trim().toUpperCase();
      const allowedForType = MATERIAL_TYPE_ALLOWED_EXTENSIONS[typeKey];
      if (allowedForType && !allowedForType.includes(ext)) {
        const label = MATERIAL_TYPE_FORMAT_LABELS[typeKey] || allowedForType.join(', ');
        return {
          valid: false,
          error: `File format "${ext.toUpperCase()}" is not allowed for ${typeKey}. Supported formats: ${label}.`,
          code: 'UNSUPPORTED_MATERIAL_FORMAT',
          status: 400,
        };
      }
    }

    const cleanMime = String(mimeType || '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    if (!rule.mimeTypes.includes(cleanMime)) {
      return {
        valid: false,
        error: `Unsupported or mismatched MIME type "${cleanMime || '(none)'}" for ${ext.toUpperCase()} file.`,
        code: 'UNSUPPORTED_MIME_TYPE',
        status: 400,
      };
    }

    if (!this.matchesMagicSignature(buffer, rule.magicKind)) {
      return {
        valid: false,
        error: `File content does not match a valid ${rule.fileFormat} signature.`,
        code: 'INVALID_FILE_SIGNATURE',
        status: 400,
      };
    }

    return {
      valid: true,
      ext: rule.ext,
      fileFormat: rule.fileFormat,
      canonicalMimeType: rule.mimeTypes[0],
    };
  }

  private static matchesMagicSignature(buffer: Buffer, kind: FormatRule['magicKind']): boolean {
    if (kind === 'PDF') {
      // Allow optional leading UTF-8 BOM or whitespace before %PDF-
      const head = buffer.subarray(0, Math.min(buffer.length, 64));
      return head.indexOf(PDF_MAGIC) !== -1;
    }
    if (kind === 'OLE2') {
      return buffer.length >= OLE2_MAGIC.length && buffer.subarray(0, 8).equals(OLE2_MAGIC);
    }
    if (kind === 'ZIP') {
      return (
        buffer.length >= 4 &&
        (buffer.subarray(0, 4).equals(ZIP_MAGIC_LOCAL) ||
          buffer.subarray(0, 4).equals(ZIP_MAGIC_EMPTY))
      );
    }
    if (kind === 'TEXT') {
      if (buffer.includes(0x00)) return false;
      const sample = buffer.subarray(0, Math.min(buffer.length, 4096));
      for (let i = 0; i < sample.length; i++) {
        const b = sample[i];
        // Reject non-whitespace ASCII control bytes
        if (b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d) {
          return false;
        }
      }
      return true;
    }
    if (kind === 'MP4') {
      // ISO Base Media File Format: 4-byte size + 'ftyp' box, excluding QuickTime 'qt  '
      if (buffer.length < 12) return false;
      const box = buffer.subarray(4, 8).toString('ascii');
      if (box !== 'ftyp') return false;
      const majorBrand = buffer.subarray(8, 12).toString('ascii');
      return majorBrand !== 'qt  ';
    }
    if (kind === 'WEBM') {
      return buffer.length >= WEBM_MAGIC.length && buffer.subarray(0, 4).equals(WEBM_MAGIC);
    }
    return false;
  }

  /**
   * Sanitizes a storage path segment (e.g. courseId or 'staging').
   */
  public static sanitizeScopeId(scopeId?: string): string {
    const clean = String(scopeId || 'staging')
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '');
    return clean || 'staging';
  }

  /**
   * Resolves a canonical storageKey (`{courseId}/{storedFileName}`) safely within storage root.
   * Rejects any directory traversal attempts (CWE-22).
   */
  public static resolveStoragePath(storageKey: string): string | null {
    const normalized = String(storageKey || '')
      .replace(/\\/g, '/')
      .trim();
    const parts = normalized.split('/').filter(Boolean);
    if (parts.length !== 2) {
      return null;
    }
    const [scopeDir, fileName] = parts;
    if (
      !/^[a-zA-Z0-9_-]{1,80}$/.test(scopeDir) ||
      !/^[a-zA-Z0-9._-]{1,180}$/.test(fileName) ||
      fileName.includes('..')
    ) {
      return null;
    }

    const root = this.getStorageRoot();
    const resolved = path.resolve(root, scopeDir, fileName);
    if (!resolved.startsWith(root + path.sep)) {
      return null;
    }
    return resolved;
  }

  /**
   * Validates, stores securely on disk, and returns canonical metadata.
   */
  public static async saveUploadedFile(params: {
    courseId?: string;
    originalFileName: string;
    mimeType: string;
    buffer: Buffer;
    materialType?: string;
  }): Promise<StoredClarityMaterialFile> {
    const check = this.validateFile({
      originalFileName: params.originalFileName,
      mimeType: params.mimeType,
      buffer: params.buffer,
      materialType: params.materialType,
    });
    if (!check.valid || !check.ext || !check.fileFormat || !check.canonicalMimeType) {
      const err: Error & { status?: number; code?: string } = new Error(
        check.error || 'Invalid file upload.'
      );
      err.status = check.status || 400;
      err.code = check.code || 'INVALID_FILE';
      throw err;
    }

    const scopeDir = this.sanitizeScopeId(params.courseId);
    const displayFileName = this.sanitizeDisplayFileName(params.originalFileName, check.ext);
    const storedFileName = `${Date.now()}-${crypto.randomBytes(10).toString('hex')}${check.ext}`;
    const storageKey = `${scopeDir}/${storedFileName}`;

    const resolvedPath = this.resolveStoragePath(storageKey);
    if (!resolvedPath) {
      const err: Error & { status?: number; code?: string } = new Error(
        'Invalid storage destination.'
      );
      err.status = 400;
      err.code = 'INVALID_STORAGE_KEY';
      throw err;
    }

    if (this.getStorageMode() === 'database') {
      await prisma.clarityMaterialFile.create({
        data: {
          storageKey,
          data: new Uint8Array(params.buffer),
          mimeType: check.canonicalMimeType,
          fileSizeBytes: params.buffer.length,
        },
      });
    } else {
      await fs.promises.mkdir(path.dirname(resolvedPath), { recursive: true });
      await fs.promises.writeFile(resolvedPath, params.buffer);
    }

    return {
      storageKey,
      originalFileName: displayFileName,
      fileFormat: check.fileFormat,
      mimeType: check.canonicalMimeType,
      fileSizeBytes: params.buffer.length,
      uploadedAt: new Date().toISOString(),
    };
  }

  /**
   * Returns verified file metadata and absolute path if the stored file exists.
   */
  public static getExistingFilePath(storageKey?: string | null): string | null {
    if (!storageKey) return null;
    const resolved = this.resolveStoragePath(storageKey);
    if (!resolved) return null;
    try {
      const stat = fs.statSync(resolved);
      if (stat.isFile()) {
        return resolved;
      }
    } catch {
      return null;
    }
    return null;
  }

  /**
   * Whether an uploaded file exists for this key, in the database or on disk.
   */
  public static async storedFileExists(storageKey?: string | null): Promise<boolean> {
    if (!storageKey || !this.resolveStoragePath(storageKey)) return false;
    try {
      const row = await prisma.clarityMaterialFile.findUnique({
        where: { storageKey },
        select: { storageKey: true },
      });
      if (row) return true;
    } catch {
      // No files table yet (migration not applied): only the disk can hold the file
    }
    return Boolean(this.getExistingFilePath(storageKey));
  }

  /**
   * Reads an uploaded file: its bytes from the database, or its path on disk.
   */
  public static async readStoredFile(
    storageKey?: string | null
  ): Promise<StoredClarityFileContent | null> {
    if (!storageKey || !this.resolveStoragePath(storageKey)) return null;
    try {
      const row = await prisma.clarityMaterialFile.findUnique({
        where: { storageKey },
        select: { data: true },
      });
      if (row) return { data: Buffer.from(row.data) };
    } catch {
      // No files table yet (migration not applied): only the disk can hold the file
    }
    const filePath = this.getExistingFilePath(storageKey);
    return filePath ? { path: filePath } : null;
  }

  /**
   * Deletes an uploaded file from the database and the disk, wherever it is.
   */
  public static async deleteByStorageKey(storageKey?: string | null): Promise<boolean> {
    if (!storageKey) return false;
    const resolved = this.resolveStoragePath(storageKey);
    if (!resolved) return false;
    let deleted = false;
    try {
      const result = await prisma.clarityMaterialFile.deleteMany({ where: { storageKey } });
      deleted = result.count > 0;
    } catch {
      // No files table yet: nothing stored in the database
    }
    try {
      await fs.promises.unlink(resolved);
      deleted = true;
    } catch {
      // Not on disk
    }
    return deleted;
  }

  /**
   * Extracts a single uploaded file (field "file" or first file field) and text fields
   * from a raw multipart/form-data Buffer without corrupting binary payloads.
   */
  public static parseMultipartSingleFile(
    rawBody: Buffer,
    contentTypeHeader: string
  ): ParsedMultipartUpload {
    const boundaryMatch = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentTypeHeader || '');
    if (!boundaryMatch) {
      const err: Error & { status?: number; code?: string } = new Error(
        'Invalid multipart/form-data header: missing boundary.'
      );
      err.status = 400;
      err.code = 'INVALID_MULTIPART_HEADER';
      throw err;
    }

    const boundary = boundaryMatch[1] || boundaryMatch[2];
    const boundaryMarker = Buffer.from(`--${boundary}`, 'latin1');
    const headerSeparator = Buffer.from('\r\n\r\n', 'latin1');
    const fields: Record<string, string> = {};
    let uploadedFile: ParsedMultipartUpload['file'] | null = null;

    let pos = rawBody.indexOf(boundaryMarker);
    while (pos !== -1) {
      const afterMarker = pos + boundaryMarker.length;
      // End boundary `--boundary--`
      if (rawBody.subarray(afterMarker, afterMarker + 2).toString('latin1') === '--') {
        break;
      }

      const partStart =
        rawBody.subarray(afterMarker, afterMarker + 2).toString('latin1') === '\r\n'
          ? afterMarker + 2
          : afterMarker;

      const nextBoundaryPos = rawBody.indexOf(boundaryMarker, partStart);
      if (nextBoundaryPos === -1) break;

      const headersEnd = rawBody.indexOf(headerSeparator, partStart);
      if (headersEnd === -1 || headersEnd > nextBoundaryPos) {
        pos = nextBoundaryPos;
        continue;
      }

      const headerBlock = rawBody.subarray(partStart, headersEnd).toString('utf8');
      // Part body ends cleanly before `\r\n--boundary`
      let bodyEnd = nextBoundaryPos;
      if (bodyEnd >= 2 && rawBody[bodyEnd - 2] === 0x0d && rawBody[bodyEnd - 1] === 0x0a) {
        bodyEnd -= 2;
      }
      const partBody = rawBody.subarray(headersEnd + headerSeparator.length, bodyEnd);

      const dispLine =
        headerBlock.split(/\r?\n/).find((l) => /^content-disposition:/i.test(l)) || '';
      const nameMatch = /name="([^"]*)"/i.exec(dispLine);
      const fileNameMatch = /filename="([^"]*)"/i.exec(dispLine);
      const typeLine = headerBlock.split(/\r?\n/).find((l) => /^content-type:/i.test(l)) || '';
      const partMime =
        typeLine.replace(/^content-type:\s*/i, '').trim() || 'application/octet-stream';
      const fieldName = nameMatch ? nameMatch[1] : '';

      if (fileNameMatch) {
        if (!uploadedFile || fieldName === 'file') {
          uploadedFile = {
            fieldName: fieldName || 'file',
            originalFileName: fileNameMatch[1],
            mimeType: partMime,
            buffer: Buffer.from(partBody),
          };
        }
      } else if (fieldName) {
        fields[fieldName] = partBody.toString('utf8');
      }

      pos = nextBoundaryPos;
    }

    if (!uploadedFile) {
      const err: Error & { status?: number; code?: string } = new Error(
        'No file found in upload request.'
      );
      err.status = 400;
      err.code = 'FILE_REQUIRED';
      throw err;
    }

    return { file: uploadedFile, fields };
  }
}
