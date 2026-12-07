/**
 * clarityMaterialStorage.service.ts
 * ============================================================================
 * Secure persistent file storage & validation for Clarity Course Study Materials.
 *
 * Implements:
 * 1. Whitelist validation for extensions (.pdf, .doc, .docx, .ppt, .pptx),
 *    canonical MIME types, and binary magic-byte signatures.
 * 2. Configurable maximum upload size (MAX_CLARITY_MATERIAL_UPLOAD_MB, default 25 MB).
 * 3. Path traversal prevention (CWE-22) with UUID-prefixed safe storage keys.
 * 4. Persistent configurable storage directory (CLARITY_UPLOADS_DIR, defaulting to
 *    Backend/uploads/clarity-materials — never ephemeral /tmp).
 * 5. Binary-safe RFC 7578 multipart/form-data single-file extraction without
 *    extra external dependencies.
 * ============================================================================
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

export type AllowedClarityFileExt = '.pdf' | '.doc' | '.docx' | '.ppt' | '.pptx';
export type AllowedClarityFileFormat = 'PDF' | 'DOC' | 'DOCX' | 'PPT' | 'PPTX';

interface FormatRule {
  ext: AllowedClarityFileExt;
  fileFormat: AllowedClarityFileFormat;
  mimeTypes: string[];
  magicKind: 'PDF' | 'OLE2' | 'ZIP';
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

export class ClarityMaterialStorageService {
  /**
   * Resolves configurable max upload size in MB (default 25 MB).
   */
  public static getMaxUploadMb(): number {
    const raw = Number(process.env.MAX_CLARITY_MATERIAL_UPLOAD_MB || 25);
    if (!Number.isFinite(raw) || raw <= 0) {
      return 25;
    }
    return Math.min(200, raw);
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
   * Extracts and validates extension + MIME + magic bytes + file size.
   */
  public static validateFile(params: {
    originalFileName: string;
    mimeType: string;
    buffer: Buffer;
  }): {
    valid: boolean;
    error?: string;
    code?: string;
    status?: number;
    ext?: AllowedClarityFileExt;
    fileFormat?: AllowedClarityFileFormat;
    canonicalMimeType?: string;
  } {
    const { originalFileName, mimeType, buffer } = params;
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
        error: `Unsupported file extension "${ext || '(none)'}". Allowed formats: PDF (.pdf), Word (.doc, .docx), PowerPoint (.ppt, .pptx).`,
        code: 'UNSUPPORTED_FILE_TYPE',
        status: 400,
      };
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
  }): Promise<StoredClarityMaterialFile> {
    const check = this.validateFile({
      originalFileName: params.originalFileName,
      mimeType: params.mimeType,
      buffer: params.buffer,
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

    await fs.promises.mkdir(path.dirname(resolvedPath), { recursive: true });
    await fs.promises.writeFile(resolvedPath, params.buffer);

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
   * Deletes an uploaded file safely from disk if it exists.
   */
  public static async deleteByStorageKey(storageKey?: string | null): Promise<boolean> {
    if (!storageKey) return false;
    const resolved = this.resolveStoragePath(storageKey);
    if (!resolved) return false;
    try {
      await fs.promises.unlink(resolved);
      return true;
    } catch {
      return false;
    }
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
