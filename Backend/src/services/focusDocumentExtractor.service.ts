/**
 * focusDocumentExtractor.service.ts
 * ============================================================================
 * Dependency-light, deterministic document extraction for Focus Question Bank CMS.
 * Supports:
 * - PDF (.pdf): FlateDecode stream decompression, ToUnicode CMap decoding, BT/ET text operators
 * - Word OOXML (.docx): ZIP Central Directory extraction + word/document.xml text parsing
 * - PowerPoint OOXML (.pptx): ZIP Central Directory extraction + ordered ppt/slides/slide*.xml parsing
 * - Legacy Word/PowerPoint (.doc, .ppt): OLE2 UTF-16LE / ASCII readable stream extraction
 * - Optional Scanned-PDF OCR fallback via configured Gemini provider (never fabricates answers)
 * ============================================================================
 */

import zlib from 'zlib';
import {
  ClarityMaterialStorageService,
  AllowedClarityFileFormat,
} from './clarityMaterialStorage.service';
import type { FocusQuestionOption } from './focusAdminCms.service';

export type FocusChallengeTier = 'Easy' | 'Medium' | 'Hard';

export interface ExtractedDocumentQuestionCandidate {
  title: string;
  description: string;
  instructions: string;
  difficulty: FocusChallengeTier | '';
  domain: string;
  questionType: 'MCQ' | 'PROMPT';
  options: FocusQuestionOption[];
  correctOptionId: string | null;
  explanation: string;
  expectedCriteria: string[];
  status: 'DRAFT' | 'APPROVED' | 'PENDING' | 'REJECTED';
  warnings: string[];
  needsReview: boolean;
}

export interface DocumentExtractionResult {
  fileName: string;
  fileFormat: AllowedClarityFileFormat;
  fileSizeBytes: number;
  extractionMethod: 'ooxml' | 'pdf_text' | 'pdf_ocr' | 'ole2_text';
  usedOcr: boolean;
  isLikelyScannedPdf: boolean;
  documentWarnings: string[];
  extractedCharCount: number;
  extractedTextSample: string;
  candidates: ExtractedDocumentQuestionCandidate[];
}

const MAX_ZIP_ENTRIES = 600;
const MAX_ZIP_TOTAL_UNCOMPRESSED_BYTES = 100 * 1024 * 1024;
const MAX_ZIP_ENTRY_BYTES = 25 * 1024 * 1024;

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function normalizeExtractedText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Pure-Node ZIP archive reader using End of Central Directory (PK\x05\x06) and
 * Central Directory records (PK\x01\x02) so Office documents with data descriptors
 * decompress reliably without external dependencies.
 */
export function extractZipEntries(zipBuffer: Buffer): Map<string, Buffer> {
  const entries = new Map<string, Buffer>();
  if (zipBuffer.length < 22) {
    throw new Error('Invalid OOXML archive: file is too small to be a valid ZIP container.');
  }

  // Search backwards for End of Central Directory signature (0x06054b50)
  const searchFloor = Math.max(0, zipBuffer.length - 65558);
  let eocdOffset = -1;
  for (let i = zipBuffer.length - 22; i >= searchFloor; i--) {
    if (
      zipBuffer[i] === 0x50 &&
      zipBuffer[i + 1] === 0x4b &&
      zipBuffer[i + 2] === 0x05 &&
      zipBuffer[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset === -1) {
    throw new Error('Invalid OOXML archive: ZIP central directory footer not found.');
  }

  const totalEntries = zipBuffer.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = zipBuffer.readUInt32LE(eocdOffset + 16);

  if (totalEntries > MAX_ZIP_ENTRIES) {
    throw new Error(
      `Archive contains too many entries (${totalEntries}; limit ${MAX_ZIP_ENTRIES}).`
    );
  }

  let cursor = centralDirOffset;
  let totalUncompressed = 0;

  for (let idx = 0; idx < totalEntries && cursor + 46 <= zipBuffer.length; idx++) {
    const sig = zipBuffer.readUInt32LE(cursor);
    if (sig !== 0x02014b50) {
      break;
    }

    const compressionMethod = zipBuffer.readUInt16LE(cursor + 10);
    const compressedSize = zipBuffer.readUInt32LE(cursor + 20);
    const uncompressedSize = zipBuffer.readUInt32LE(cursor + 24);
    const nameLen = zipBuffer.readUInt16LE(cursor + 28);
    const extraLen = zipBuffer.readUInt16LE(cursor + 30);
    const commentLen = zipBuffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = zipBuffer.readUInt32LE(cursor + 42);

    const fileName = zipBuffer.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    cursor += 46 + nameLen + extraLen + commentLen;

    if (!fileName || fileName.endsWith('/')) continue;
    if (uncompressedSize > MAX_ZIP_ENTRY_BYTES) {
      throw new Error(`Archive entry "${fileName}" exceeds per-entry size limit.`);
    }

    if (localHeaderOffset + 30 > zipBuffer.length) continue;
    if (zipBuffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) continue;

    const localNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = Math.min(zipBuffer.length, dataStart + compressedSize);
    if (dataStart > zipBuffer.length || dataEnd < dataStart) continue;

    const compressedSlice = zipBuffer.subarray(dataStart, dataEnd);
    let contentBuf: Buffer;
    if (compressionMethod === 0) {
      contentBuf = Buffer.from(compressedSlice);
    } else if (compressionMethod === 8) {
      contentBuf = zlib.inflateRawSync(compressedSlice, { maxOutputLength: MAX_ZIP_ENTRY_BYTES });
    } else {
      continue;
    }

    totalUncompressed += contentBuf.length;
    if (totalUncompressed > MAX_ZIP_TOTAL_UNCOMPRESSED_BYTES) {
      throw new Error('Archive expanded beyond the allowed uncompressed safety threshold.');
    }

    entries.set(fileName.replace(/\\/g, '/'), contentBuf);
  }

  return entries;
}

/**
 * Parses Word OOXML (`word/document.xml`) preserving paragraph and table boundaries.
 */
export function extractTextFromDocx(buffer: Buffer): string {
  const entries = extractZipEntries(buffer);
  const docXmlBuf = entries.get('word/document.xml');
  if (!docXmlBuf) {
    throw new Error('Invalid DOCX document: missing word/document.xml inside archive.');
  }

  let xml = docXmlBuf.toString('utf8');
  // Exclude deleted tracked changes (<w:del>...</w:del>) so obsolete edits aren't imported
  xml = xml.replace(/<w:del\b[\s\S]*?<\/w:del>/gi, '');
  // Preserve structural breaks
  xml = xml
    .replace(/<w:tab\b[^>]*\/?>/gi, '\t')
    .replace(/<w:br\b[^>]*\/?>/gi, '\n')
    .replace(/<w:cr\b[^>]*\/?>/gi, '\n')
    .replace(/<\/w:tc>/gi, ' | ')
    .replace(/<\/w:tr>/gi, '\n')
    .replace(/<\/w:p>/gi, '\n');

  const textChunks: string[] = [];
  const tokenRegex = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|(\n|\t| \| )/gi;
  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(xml)) !== null) {
    if (match[1] !== undefined) {
      textChunks.push(decodeXmlEntities(match[1]));
    } else if (match[2]) {
      textChunks.push(match[2]);
    }
  }

  return normalizeExtractedText(textChunks.join('').replace(/ \| \n/g, '\n'));
}

function parseSlideXmlText(xmlRaw: string): string {
  const xml = xmlRaw
    .replace(/<a:br\b[^>]*\/?>/gi, '\n')
    .replace(/<\/a:p>/gi, '\n')
    .replace(/<\/a:tr>/gi, '\n')
    .replace(/<\/a:tc>/gi, ' | ');

  const chunks: string[] = [];
  const tokenRegex = /<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>|(\n| \| )/gi;
  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(xml)) !== null) {
    if (match[1] !== undefined) {
      chunks.push(decodeXmlEntities(match[1]));
    } else if (match[2]) {
      chunks.push(match[2]);
    }
  }
  return normalizeExtractedText(chunks.join('').replace(/ \| \n/g, '\n'));
}

/**
 * Parses PowerPoint OOXML (`ppt/slides/slide*.xml`) in slide order.
 */
export function extractTextFromPptx(buffer: Buffer): string {
  const entries = extractZipEntries(buffer);
  const slideEntries = Array.from(entries.keys())
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const na = parseInt(a.match(/slide(\d+)\.xml/i)?.[1] || '0', 10);
      const nb = parseInt(b.match(/slide(\d+)\.xml/i)?.[1] || '0', 10);
      return na - nb;
    });

  if (slideEntries.length === 0) {
    throw new Error('Invalid PPTX presentation: no slide XML files found inside archive.');
  }

  const slideBlocks: string[] = [];
  for (const slidePath of slideEntries) {
    const slideNum = slidePath.match(/slide(\d+)\.xml/i)?.[1] || '';
    const slideXml = entries.get(slidePath)!.toString('utf8');
    const slideText = parseSlideXmlText(slideXml);

    const notesPath = `ppt/notesSlides/notesSlide${slideNum}.xml`;
    const notesBuf = entries.get(notesPath);
    const notesText = notesBuf ? parseSlideXmlText(notesBuf.toString('utf8')) : '';

    const combined = [slideText, notesText].filter(Boolean).join('\n');
    if (combined) {
      slideBlocks.push(`--- Slide ${slideNum} ---\n${combined}`);
    }
  }

  return normalizeExtractedText(slideBlocks.join('\n\n'));
}

/**
 * Parses PDF ToUnicode CMap tables (beginbfchar / beginbfrange) for accurate UTF text decoding.
 */
function buildToUnicodeMap(streamText: string): Map<number, string> {
  const map = new Map<number, string>();
  if (!streamText.includes('begincmap') && !streamText.includes('beginbfchar')) {
    return map;
  }

  const decodeHexUtf16 = (hexStr: string): string => {
    const clean = hexStr.replace(/\s+/g, '');
    if (clean.length % 4 === 0 && clean.length >= 4) {
      let out = '';
      for (let i = 0; i < clean.length; i += 4) {
        const cp = parseInt(clean.slice(i, i + 4), 16);
        if (Number.isFinite(cp) && cp > 0) out += String.fromCharCode(cp);
      }
      return out;
    }
    const cp = parseInt(clean, 16);
    return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
  };

  const bfCharRegex = /beginbfchar([\s\S]*?)endbfchar/g;
  let m: RegExpExecArray | null;
  while ((m = bfCharRegex.exec(streamText)) !== null) {
    const pairRegex = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g;
    let p: RegExpExecArray | null;
    while ((p = pairRegex.exec(m[1])) !== null) {
      map.set(parseInt(p[1], 16), decodeHexUtf16(p[2]));
    }
  }

  const bfRangeRegex = /beginbfrange([\s\S]*?)endbfrange/g;
  while ((m = bfRangeRegex.exec(streamText)) !== null) {
    const rangeRegex = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g;
    let r: RegExpExecArray | null;
    while ((r = rangeRegex.exec(m[1])) !== null) {
      const start = parseInt(r[1], 16);
      const end = parseInt(r[2], 16);
      let dst = parseInt(r[3], 16);
      for (let code = start; code <= end && code - start < 512; code++) {
        map.set(code, String.fromCodePoint(dst++));
      }
    }
  }

  return map;
}

function decodePdfLiteralString(rawInsideParens: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < rawInsideParens.length; i++) {
    const ch = rawInsideParens[i];
    if (ch !== '\\') {
      bytes.push(rawInsideParens.charCodeAt(i) & 0xff);
      continue;
    }
    i++;
    if (i >= rawInsideParens.length) break;
    const esc = rawInsideParens[i];
    if (esc === 'n') bytes.push(0x0a);
    else if (esc === 'r') bytes.push(0x0d);
    else if (esc === 't') bytes.push(0x09);
    else if (esc === 'b') bytes.push(0x08);
    else if (esc === 'f') bytes.push(0x0c);
    else if (esc === '\n' || esc === '\r') {
      if (esc === '\r' && rawInsideParens[i + 1] === '\n') i++;
    } else if (/[0-7]/.test(esc)) {
      let oct = esc;
      for (
        let k = 0;
        k < 2 && i + 1 < rawInsideParens.length && /[0-7]/.test(rawInsideParens[i + 1]);
        k++
      ) {
        oct += rawInsideParens[++i];
      }
      bytes.push(parseInt(oct, 8) & 0xff);
    } else {
      bytes.push(esc.charCodeAt(0) & 0xff);
    }
  }

  // Detect UTF-16BE BOM (\xFE\xFF)
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    }
    return out;
  }

  return Buffer.from(bytes).toString('latin1');
}

function decodePdfHexString(hexRaw: string, cmap: Map<number, string>): string {
  const clean = hexRaw.replace(/\s+/g, '');
  if (!clean) return '';

  // UTF-16BE BOM FEFF
  if (/^FEFF/i.test(clean) && clean.length >= 8) {
    let out = '';
    for (let i = 4; i + 3 < clean.length; i += 4) {
      out += String.fromCharCode(parseInt(clean.slice(i, i + 4), 16));
    }
    return out;
  }

  if (cmap.size > 0) {
    const step = clean.length % 4 === 0 ? 4 : 2;
    let out = '';
    let matched = false;
    for (let i = 0; i + step <= clean.length; i += step) {
      const code = parseInt(clean.slice(i, i + step), 16);
      const mapped = cmap.get(code);
      if (mapped !== undefined) {
        out += mapped;
        matched = true;
      } else if (code >= 32 && code < 127) {
        out += String.fromCharCode(code);
      }
    }
    if (matched) return out;
  }

  let ascii = '';
  for (let i = 0; i + 1 < clean.length; i += 2) {
    const b = parseInt(clean.slice(i, i + 2), 16);
    if (b >= 32 || b === 9 || b === 10 || b === 13) {
      ascii += String.fromCharCode(b);
    }
  }
  return ascii;
}

function extractTextOperatorsFromStream(streamText: string, cmap: Map<number, string>): string {
  const output: string[] = [];
  const btRegex = /\bBT\b([\s\S]*?)\bET\b/g;
  let btMatch: RegExpExecArray | null;

  const parseTextOperands = (block: string) => {
    let i = 0;
    while (i < block.length) {
      const ch = block[i];
      if (ch === '(') {
        // Scan balanced literal string
        let raw = '';
        let depth = 1;
        i++;
        while (i < block.length && depth > 0) {
          const cur = block[i];
          if (cur === '\\' && i + 1 < block.length) {
            raw += cur + block[i + 1];
            i += 2;
            continue;
          }
          if (cur === '(') depth++;
          else if (cur === ')') {
            depth--;
            if (depth === 0) {
              i++;
              break;
            }
          }
          raw += cur;
          i++;
        }
        const decoded = decodePdfLiteralString(raw);
        if (decoded) output.push(decoded);
        continue;
      }

      if (ch === '<' && block[i + 1] !== '<') {
        const end = block.indexOf('>', i + 1);
        if (end !== -1) {
          const decoded = decodePdfHexString(block.slice(i + 1, end), cmap);
          if (decoded) output.push(decoded);
          i = end + 1;
          continue;
        }
      }

      if (
        ch === 'T' &&
        (block[i + 1] === 'd' ||
          block[i + 1] === 'D' ||
          block[i + 1] === '*' ||
          block[i + 1] === 'm')
      ) {
        const nextChar = block[i + 2] || ' ';
        if (/[\s(<\[]/.test(nextChar) || i + 2 >= block.length) {
          // Td with significant negative Y or T* implies a line break
          output.push(block[i + 1] === '*' || block[i + 1] === 'm' ? '\n' : '\n');
          i += 2;
          continue;
        }
      }

      if (ch === "'" && /[\s(<\[E]/.test(block[i + 1] || ' ')) {
        output.push('\n');
      }

      // Large negative kerning inside TJ arrays (`-150` etc.) approximates space
      if (ch === '-' && /\d/.test(block[i + 1] || '')) {
        let numStr = '-';
        let j = i + 1;
        while (j < block.length && /[\d.]/.test(block[j])) {
          numStr += block[j++];
        }
        const val = Number(numStr);
        if (Number.isFinite(val) && val <= -120) {
          output.push(' ');
        }
        i = j;
        continue;
      }

      i++;
    }
  };

  while ((btMatch = btRegex.exec(streamText)) !== null) {
    parseTextOperands(btMatch[1]);
    output.push('\n');
  }

  return output
    .join('')
    .replace(/[ \t]+/g, ' ')
    .replace(/ \n/g, '\n');
}

/**
 * Extracts selectable text from PDF documents using stream decompression + BT/ET operator parsing.
 */
export function extractTextFromPdf(buffer: Buffer): {
  text: string;
  pageCount: number;
  hasImageXObjects: boolean;
  isLikelyScanned: boolean;
} {
  const latin = buffer.toString('latin1');
  const pageMatches = latin.match(/\/Type\s*\/Page\b(?!s)/g);
  const pageCount = Math.max(1, pageMatches ? pageMatches.length : 1);
  const hasImageXObjects = /\/Subtype\s*\/Image\b/.test(latin);

  const decodedStreams: string[] = [];
  const cmap = new Map<number, string>();

  let searchPos = 0;
  while (searchPos < buffer.length) {
    const streamTokenIdx = buffer.indexOf('stream', searchPos, 'latin1');
    if (streamTokenIdx === -1) break;

    // Ensure token is preceded by whitespace / `>>`
    const prevByte = streamTokenIdx > 0 ? buffer[streamTokenIdx - 1] : 0;
    if (streamTokenIdx > 0 && ![0x3e, 0x20, 0x0a, 0x0d, 0x09].includes(prevByte)) {
      searchPos = streamTokenIdx + 6;
      continue;
    }

    let dataStart = streamTokenIdx + 6;
    if (buffer[dataStart] === 0x0d && buffer[dataStart + 1] === 0x0a) {
      dataStart += 2;
    } else if (buffer[dataStart] === 0x0a || buffer[dataStart] === 0x0d) {
      dataStart += 1;
    } else {
      searchPos = streamTokenIdx + 6;
      continue;
    }

    const endStreamIdx = buffer.indexOf('endstream', dataStart, 'latin1');
    if (endStreamIdx === -1) break;

    let dataEnd = endStreamIdx;
    if (buffer[dataEnd - 1] === 0x0a) dataEnd--;
    if (buffer[dataEnd - 1] === 0x0d) dataEnd--;

    const dictSlice = buffer
      .subarray(Math.max(0, streamTokenIdx - 512), streamTokenIdx)
      .toString('latin1');
    const isFlate = /\/Filter\s*(\[[^\]]*)?\/FlateDecode/.test(dictSlice);
    const streamBytes = buffer.subarray(dataStart, Math.max(dataStart, dataEnd));

    let rawStreamText = '';
    if (isFlate && streamBytes.length > 0) {
      try {
        rawStreamText = zlib
          .inflateSync(streamBytes, { maxOutputLength: MAX_ZIP_ENTRY_BYTES })
          .toString('latin1');
      } catch {
        try {
          rawStreamText = zlib
            .inflateRawSync(streamBytes, { maxOutputLength: MAX_ZIP_ENTRY_BYTES })
            .toString('latin1');
        } catch {
          rawStreamText = '';
        }
      }
    } else if (!/\/Subtype\s*\/Image\b/.test(dictSlice)) {
      rawStreamText = streamBytes.toString('latin1');
    }

    if (rawStreamText) {
      const localMap = buildToUnicodeMap(rawStreamText);
      localMap.forEach((v, k) => cmap.set(k, v));
      if (/\bBT\b/.test(rawStreamText)) {
        decodedStreams.push(rawStreamText);
      }
    }

    searchPos = endStreamIdx + 9;
  }

  // Fallback for PDFs with inline uncompressed BT/ET outside stream markers
  if (decodedStreams.length === 0 && /\bBT\b/.test(latin)) {
    decodedStreams.push(latin);
  }

  const textParts = decodedStreams
    .map((s) => extractTextOperatorsFromStream(s, cmap))
    .map((t) => t.trim())
    .filter(Boolean);

  const text = normalizeExtractedText(textParts.join('\n\n'));
  const meaningfulChars = text.replace(/[^a-zA-Z0-9]/g, '').length;
  const isLikelyScanned = meaningfulChars < 30 || (hasImageXObjects && meaningfulChars < 80);

  return {
    text,
    pageCount,
    hasImageXObjects,
    isLikelyScanned,
  };
}

/**
 * Extracts readable UTF-16LE and ASCII text runs from legacy OLE2 `.doc` and `.ppt` binaries.
 */
export function extractTextFromLegacyBinary(buffer: Buffer): string {
  const chunks: string[] = [];

  // 1. Scan UTF-16LE strings (Word/PowerPoint often stores unicode body segments in UTF-16LE)
  let utf16Current = '';
  for (let i = 0; i + 1 < buffer.length; i += 2) {
    const code = buffer.readUInt16LE(i);
    if (
      (code >= 0x0020 && code <= 0x007e) ||
      code === 0x000a ||
      code === 0x000d ||
      code === 0x0009
    ) {
      utf16Current += code === 0x000d ? '\n' : String.fromCharCode(code);
    } else {
      if (utf16Current.trim().length >= 8) {
        chunks.push(utf16Current);
      }
      utf16Current = '';
    }
  }
  if (utf16Current.trim().length >= 8) {
    chunks.push(utf16Current);
  }

  // 2. Scan clean ASCII runs if UTF-16LE yielded minimal content
  const asciiSource = chunks.join('\n');
  if (asciiSource.replace(/\s+/g, '').length < 60) {
    let asciiCurrent = '';
    for (let i = 0; i < buffer.length; i++) {
      const b = buffer[i];
      if ((b >= 0x20 && b <= 0x7e) || b === 0x0a || b === 0x0d || b === 0x09) {
        asciiCurrent += b === 0x0d ? '\n' : String.fromCharCode(b);
      } else {
        if (asciiCurrent.trim().length >= 12 && /[a-zA-Z]{3,}/.test(asciiCurrent)) {
          chunks.push(asciiCurrent);
        }
        asciiCurrent = '';
      }
    }
    if (asciiCurrent.trim().length >= 12 && /[a-zA-Z]{3,}/.test(asciiCurrent)) {
      chunks.push(asciiCurrent);
    }
  }

  const NOISE_PATTERNS = [
    /Root Entry/i,
    /SummaryInformation/i,
    /WordDocument/i,
    /Microsoft Office/i,
    /Times New Roman/i,
    /Calibri/i,
    /Normal\.dot/i,
  ];

  const cleanedLines = chunks
    .join('\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => {
      if (line.length < 3) return false;
      if (NOISE_PATTERNS.some((rx) => rx.test(line))) return false;
      const alnum = line.replace(/[^a-zA-Z0-9]/g, '').length;
      return alnum >= Math.max(2, Math.floor(line.length * 0.35));
    });

  return normalizeExtractedText(cleanedLines.join('\n'));
}

async function attemptScannedPdfOcr(pdfBuffer: Buffer): Promise<string | null> {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;

  try {
    // Dynamic import keeps unit tests cleanly isolated when GEMINI_API_KEY is unset
    const { GoogleGenerativeAI } = await import('@google/generative-ai');
    const genAI = new GoogleGenerativeAI(apiKey);
    const modelName = String(process.env.GEMINI_OCR_MODEL || 'gemini-2.5-flash').trim();
    const model = genAI.getGenerativeModel({ model: modelName });

    const result = await model.generateContent([
      {
        text: [
          'Transcribe ALL quiz, prompt engineering, or assessment questions visible in this scanned PDF verbatim.',
          'Preserve question numbering (Q1., Q2.), Difficulty tags, MCQ options (A., B., C., D.), Answer/Key lines, and Explanations EXACTLY as written.',
          'CRITICAL: Do NOT invent or guess missing options, correct answers, or explanations that are not shown in the document.',
        ].join(' '),
      },
      {
        inlineData: {
          mimeType: 'application/pdf',
          data: pdfBuffer.toString('base64'),
        },
      },
    ]);

    const txt = result?.response?.text?.() || '';
    return txt.trim() || null;
  } catch {
    return null;
  }
}

function normalizeDifficultyLabel(raw: string): FocusChallengeTier | '' {
  const clean = raw.trim().toLowerCase();
  if (!clean) return '';
  if (clean.includes('easy') || clean.includes('beginner') || clean.includes('basic'))
    return 'Easy';
  if (clean.includes('medium') || clean.includes('intermediate')) return 'Medium';
  if (clean.includes('hard') || clean.includes('advanced') || clean.includes('expert'))
    return 'Hard';
  return '';
}

function splitInlineMcqOptions(
  line: string
): Array<{ id: string; label: string; isMarkedCorrect: boolean }> {
  // Handle single line like: `A) Foo   B) Bar   C) Baz   D) Qux`
  const inlineMatches = Array.from(
    line.matchAll(
      /(?:^|\s)(\*?)([A-Fa-f])\s*[).:\]]\s+([^\n]*?)(?=(?:\s+\*?[A-Fa-f]\s*[).:\]]\s+)|$)/g
    )
  );
  if (inlineMatches.length < 2) return [];
  return inlineMatches
    .map((m) => {
      const rawLabel = m[3].trim();
      const markedInLabel = /\((?:correct|ans|answer)\)|\[(?:correct|ans)\]|✓|✔/i.test(rawLabel);
      const label = rawLabel
        .replace(/\((?:correct|ans|answer)\)|\[(?:correct|ans)\]|✓|✔/gi, '')
        .trim();
      return {
        id: m[2].toUpperCase(),
        label,
        isMarkedCorrect: Boolean(m[1]) || markedInLabel,
      };
    })
    .filter((o) => o.label.length > 0);
}

function parseSingleQuestionBlock(rawBlock: string): ExtractedDocumentQuestionCandidate | null {
  const cleanedBlock = rawBlock.replace(/^---\s*Slide\s*\d+\s*---\s*/i, '').trim();
  if (!cleanedBlock || cleanedBlock.length < 8) return null;

  const lines = cleanedBlock
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;

  const warnings: string[] = [];
  let title = '';
  let domain = '';
  let difficulty: FocusChallengeTier | '' = '';
  let explicitType: 'MCQ' | 'PROMPT' | null = null;
  let instructions = '';
  let explanation = '';
  let rawAnswer = '';
  const expectedCriteria: string[] = [];
  const options: FocusQuestionOption[] = [];
  let markedCorrectFromOption: string | null = null;
  const stemLines: string[] = [];

  type ActiveSection = 'stem' | 'instructions' | 'explanation' | 'criteria';
  let activeSection: ActiveSection = 'stem';

  // Strip leading `Q1.`, `Question 1:`, `1.`, `1)` on first line
  const firstLineClean = lines[0]
    .replace(/^(?:question\s*#?\s*\d+|q\s*#?\s*\d+|\d+)\s*[.):\-]\s*/i, '')
    .trim();
  const workingLines = [firstLineClean, ...lines.slice(1)].filter(Boolean);

  for (const line of workingLines) {
    // Check inline bracket tags e.g. `[Easy] [Prompt Engineering]`
    const bracketDiff = /\[(Easy|Medium|Hard|Beginner|Intermediate|Advanced)\]/i.exec(line);
    if (bracketDiff && !difficulty) {
      difficulty = normalizeDifficultyLabel(bracketDiff[1]);
    }

    // Labeled metadata lines
    const titleMatch = /^(?:title|question title)\s*:\s*(.+)$/i.exec(line);
    if (titleMatch) {
      title = titleMatch[1].trim();
      activeSection = 'stem';
      continue;
    }

    const diffMatch = /^(?:difficulty|level)\s*:\s*(.+)$/i.exec(line);
    if (diffMatch) {
      difficulty = normalizeDifficultyLabel(diffMatch[1]);
      continue;
    }

    const domainMatch = /^(?:domain|topic|category|module)\s*:\s*(.+)$/i.exec(line);
    if (domainMatch) {
      domain = domainMatch[1].trim();
      continue;
    }

    const typeMatch = /^(?:type|question type|format)\s*:\s*(.+)$/i.exec(line);
    if (typeMatch) {
      const val = typeMatch[1].trim().toUpperCase();
      if (val.includes('MCQ') || val.includes('CHOICE')) explicitType = 'MCQ';
      else if (val.includes('PROMPT') || val.includes('OPEN') || val.includes('ESSAY')) {
        explicitType = 'PROMPT';
      }
      continue;
    }

    const instrMatch =
      /^(?:instructions?|scenario|constraints?|task instructions?)\s*:\s*(.*)$/i.exec(line);
    if (instrMatch) {
      activeSection = 'instructions';
      if (instrMatch[1].trim()) {
        instructions = instructions
          ? `${instructions}\n${instrMatch[1].trim()}`
          : instrMatch[1].trim();
      }
      continue;
    }

    const explMatch = /^(?:explanation|rationale|reason)\s*:\s*(.*)$/i.exec(line);
    if (explMatch) {
      activeSection = 'explanation';
      if (explMatch[1].trim()) {
        explanation = explanation ? `${explanation} ${explMatch[1].trim()}` : explMatch[1].trim();
      }
      continue;
    }

    const criteriaMatch =
      /^(?:expected criteria|evaluation criteria|criteria|rubric)\s*:\s*(.*)$/i.exec(line);
    if (criteriaMatch) {
      activeSection = 'criteria';
      const val = criteriaMatch[1].trim();
      if (val) {
        val
          .split(/[;|]/)
          .map((c) => c.replace(/^[-*•\d.)]+\s*/, '').trim())
          .filter(Boolean)
          .forEach((c) => expectedCriteria.push(c));
      }
      continue;
    }

    const ansMatch = /^(?:correct answer|correct option|answer|ans|key)\s*:\s*(.+)$/i.exec(line);
    if (ansMatch) {
      rawAnswer = ansMatch[1].trim();
      activeSection = 'stem';
      continue;
    }

    // Multiple options on the same line
    const inlineOpts = splitInlineMcqOptions(line);
    if (inlineOpts.length >= 2) {
      for (const opt of inlineOpts) {
        if (!options.some((existing) => existing.id === opt.id)) {
          options.push({ id: opt.id, label: opt.label });
          if (opt.isMarkedCorrect && !markedCorrectFromOption) {
            markedCorrectFromOption = opt.id;
          }
        }
      }
      continue;
    }

    // Single option on its own line: `A. Label`, `(A) Label`, `Option A: Label`, `*B) Label`
    const optMatch =
      /^(?:(\*)\s*)?(?:option\s+)?(?:\(([A-Fa-f])\)|([A-Fa-f])\s*[).:\]])\s+(.+)$/i.exec(line);
    if (optMatch) {
      const optId = (optMatch[2] || optMatch[3]).toUpperCase();
      const rawOptLabel = optMatch[4].trim();
      const markedInLabel = /\((?:correct|ans|answer)\)|\[(?:correct|ans)\]|✓|✔/i.test(rawOptLabel);
      const cleanLabel = rawOptLabel
        .replace(/\((?:correct|ans|answer)\)|\[(?:correct|ans)\]|✓|✔/gi, '')
        .trim();
      if (cleanLabel && !options.some((o) => o.id === optId)) {
        options.push({ id: optId, label: cleanLabel });
        if ((optMatch[1] || markedInLabel) && !markedCorrectFromOption) {
          markedCorrectFromOption = optId;
        }
      }
      continue;
    }

    // Continuation inside a multi-line section
    if (activeSection === 'criteria') {
      const cleanCrit = line.replace(/^[-*•\d.)]+\s*/, '').trim();
      if (cleanCrit) expectedCriteria.push(cleanCrit);
      continue;
    }
    if (activeSection === 'explanation') {
      explanation = explanation ? `${explanation} ${line}` : line;
      continue;
    }
    if (activeSection === 'instructions') {
      instructions = instructions ? `${instructions}\n${line}` : line;
      continue;
    }

    const descMatch = /^(?:description|question|prompt)\s*:\s*(.*)$/i.exec(line);
    if (descMatch) {
      if (descMatch[1].trim()) stemLines.push(descMatch[1].trim());
      continue;
    }

    stemLines.push(
      line.replace(/\[(Easy|Medium|Hard|Beginner|Intermediate|Advanced)\]/gi, '').trim()
    );
  }

  const description = stemLines.join(' ').replace(/\s+/g, ' ').trim() || title;
  if (!title && description) {
    // Derive concise title strictly from extracted question stem without inventing facts
    const firstSentence = description.split(/(?<=[?.!])\s+/)[0] || description;
    title = firstSentence.length > 120 ? `${firstSentence.slice(0, 117).trim()}...` : firstSentence;
  }

  if (!title || description.length < 5) {
    return null;
  }

  const questionType: 'MCQ' | 'PROMPT' =
    options.length >= 2
      ? 'MCQ'
      : explicitType ||
        (expectedCriteria.length > 0 ? 'PROMPT' : options.length > 0 ? 'MCQ' : 'PROMPT');

  // Resolve correctOptionId strictly from explicit answer markers only
  let correctOptionId: string | null = markedCorrectFromOption;
  if (!correctOptionId && rawAnswer && options.length > 0) {
    const letterMatch = /^(?:option\s+)?\(?([A-Fa-f])\)?(?:[).:\s]|$)/i.exec(rawAnswer);
    if (letterMatch) {
      const candidateId = letterMatch[1].toUpperCase();
      if (options.some((o) => o.id === candidateId)) {
        correctOptionId = candidateId;
      }
    }
    if (!correctOptionId) {
      const byExactLabel = options.find(
        (o) => o.label.trim().toLowerCase() === rawAnswer.trim().toLowerCase()
      );
      if (byExactLabel) {
        correctOptionId = byExactLabel.id;
      }
    }
  }

  // Flag missing/ambiguous details clearly instead of inventing them
  if (!difficulty) {
    warnings.push('Difficulty was not specified in the document; select Easy, Medium, or Hard.');
  }
  if (!domain) {
    warnings.push(
      'Domain/topic was not specified in the document; assign a domain before importing.'
    );
  }
  if (questionType === 'MCQ') {
    if (options.length < 2) {
      warnings.push('MCQ has fewer than 2 detected options; review or add options.');
    }
    if (!correctOptionId) {
      warnings.push(
        'Correct answer was not explicitly provided in the document (not auto-guessed).'
      );
    }
    if (!explanation) {
      warnings.push('Explanation was not provided in the document (required before Approval).');
    }
  } else {
    if (!explicitType && expectedCriteria.length === 0) {
      warnings.push(
        'Question type inferred as PROMPT (no MCQ options found); verify question type.'
      );
    }
    if (expectedCriteria.length === 0) {
      warnings.push(
        'Expected criteria were not listed in the document (required before Approval).'
      );
    }
  }

  return {
    title,
    description,
    instructions,
    difficulty,
    domain,
    questionType,
    options: questionType === 'MCQ' ? options : [],
    correctOptionId: questionType === 'MCQ' ? correctOptionId : null,
    explanation,
    expectedCriteria: questionType === 'PROMPT' ? expectedCriteria : [],
    status: 'DRAFT',
    warnings,
    needsReview: warnings.length > 0,
  };
}

/**
 * Splits extracted document text into distinct question blocks and parses each block
 * into a structured candidate without inventing missing answers or options.
 */
export function parseExtractedDocumentQuestions(
  rawText: string
): ExtractedDocumentQuestionCandidate[] {
  const normalized = normalizeExtractedText(rawText);
  if (!normalized) return [];

  // 1. Prefer splitting by explicit numbered question headings (`Q1.`, `Question 1:`, `\n1. `)
  const lines = normalized.split('\n');
  const blocks: string[] = [];
  let current: string[] = [];
  const questionStartRx =
    /^(?:(?:question|q)\s*#?\s*\d+\s*[.):\-]|\d{1,3}\s*[).]\s+(?=[A-Za-z"'(]))/i;
  const slideBreakRx = /^---\s*Slide\s*\d+\s*---$/i;

  const hasExplicitQuestionNumbers = lines.some((l) => questionStartRx.test(l.trim()));

  if (hasExplicitQuestionNumbers) {
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (slideBreakRx.test(line)) {
        // Only treat slide header as separator if current block already has meaningful content
        if (current.length > 0) {
          blocks.push(current.join('\n'));
          current = [];
        }
        continue;
      }
      if (questionStartRx.test(line) && current.length > 0) {
        blocks.push(current.join('\n'));
        current = [rawLine];
      } else {
        current.push(rawLine);
      }
    }
    if (current.length > 0) blocks.push(current.join('\n'));
  } else if (
    slideBreakRx.test(lines[0]?.trim() || '') &&
    lines.some((l, i) => i > 0 && slideBreakRx.test(l.trim()))
  ) {
    // 2. Slide-per-question PPTX fallback
    const slideChunks = normalized.split(/^---\s*Slide\s*\d+\s*---$/im);
    for (const chunk of slideChunks) {
      if (chunk.trim()) blocks.push(chunk.trim());
    }
  } else {
    // 3. Double-newline section blocks when markers (`Title:`, `Difficulty:`, `A.`, `Answer:`) start blocks
    const paragraphChunks = normalized.split(/\n{2,}/);
    for (const chunk of paragraphChunks) {
      if (
        /^(?:title|question|difficulty|domain)\s*:/im.test(chunk) ||
        /\n\s*A\s*[).]/m.test(chunk)
      ) {
        blocks.push(chunk);
      } else if (blocks.length > 0) {
        blocks[blocks.length - 1] += `\n\n${chunk}`;
      } else {
        blocks.push(chunk);
      }
    }
  }

  return blocks
    .map((block) => parseSingleQuestionBlock(block))
    .filter((candidate): candidate is ExtractedDocumentQuestionCandidate => candidate !== null);
}

export class FocusDocumentExtractorService {
  /**
   * Validates an uploaded document using the shared Clarity/AIIMS file signature & size rules
   * (.pdf, .doc, .docx, .ppt, .pptx, max 25 MB configurable), extracts text, and parses questions.
   */
  public static async extractQuestionsFromUploadedFile(params: {
    originalFileName: string;
    mimeType: string;
    buffer: Buffer;
  }): Promise<DocumentExtractionResult> {
    const validation = ClarityMaterialStorageService.validateFile({
      originalFileName: params.originalFileName,
      mimeType: params.mimeType,
      buffer: params.buffer,
    });

    if (!validation.valid || !validation.fileFormat || !validation.ext) {
      const err: Error & { status?: number; code?: string } = new Error(
        validation.error || 'Invalid document file.'
      );
      err.status = validation.status || 400;
      err.code = validation.code || 'INVALID_DOCUMENT_FILE';
      throw err;
    }

    const safeFileName = ClarityMaterialStorageService.sanitizeDisplayFileName(
      params.originalFileName,
      validation.ext
    );

    const documentWarnings: string[] = [];
    let extractedText = '';
    let extractionMethod: DocumentExtractionResult['extractionMethod'] = 'ooxml';
    let usedOcr = false;
    let isLikelyScannedPdf = false;

    if (validation.fileFormat === 'DOCX') {
      extractedText = extractTextFromDocx(params.buffer);
      extractionMethod = 'ooxml';
    } else if (validation.fileFormat === 'PPTX') {
      extractedText = extractTextFromPptx(params.buffer);
      extractionMethod = 'ooxml';
    } else if (validation.fileFormat === 'PDF') {
      const pdfRes = extractTextFromPdf(params.buffer);
      extractedText = pdfRes.text;
      extractionMethod = 'pdf_text';
      isLikelyScannedPdf = pdfRes.isLikelyScanned;

      if (pdfRes.isLikelyScanned) {
        const ocrText = await attemptScannedPdfOcr(params.buffer);
        if (ocrText) {
          extractedText = ocrText;
          extractionMethod = 'pdf_ocr';
          usedOcr = true;
          documentWarnings.push(
            'Scanned PDF detected: text was extracted via OCR. Carefully review every extracted option, answer, and difficulty before importing.'
          );
        } else {
          documentWarnings.push(
            'This PDF appears scanned or contains minimal selectable text. OCR is unavailable (GEMINI_API_KEY not configured or OCR returned no text); please review or upload a text-based PDF/DOCX/PPTX.'
          );
        }
      }
    } else {
      // Legacy binary .doc or .ppt
      extractedText = extractTextFromLegacyBinary(params.buffer);
      extractionMethod = 'ole2_text';
      documentWarnings.push(
        `Legacy ${validation.fileFormat} binary format parsed via text-stream extraction. Verify formatting in the editable preview (converting to .docx or .pptx preserves richer structure).`
      );
    }

    const candidates = parseExtractedDocumentQuestions(extractedText);
    if (candidates.length === 0) {
      documentWarnings.push(
        'No structured questions could be parsed from this document. Check that questions are numbered (e.g., Q1., 1.) or clearly formatted with A./B./C./D. options.'
      );
    }

    return {
      fileName: safeFileName,
      fileFormat: validation.fileFormat,
      fileSizeBytes: params.buffer.length,
      extractionMethod,
      usedOcr,
      isLikelyScannedPdf,
      documentWarnings,
      extractedCharCount: extractedText.length,
      extractedTextSample: extractedText.slice(0, 1200),
      candidates,
    };
  }
}
