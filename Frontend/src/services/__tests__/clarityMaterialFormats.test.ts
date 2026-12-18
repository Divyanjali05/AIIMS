import { describe, it, expect } from 'vitest';
import {
  MAX_CLARITY_MATERIAL_UPLOAD_BYTES,
  MAX_CLARITY_MATERIAL_UPLOAD_MB,
  canHavePdfCopy,
  getMaterialTypeFormatSpec,
  isUploadFormatCompatibleWithType,
  planBulkMaterialUploads,
  titleFromFileName,
  validateClarityMaterialFile,
} from '../../utils/clarityMaterialFormats';

describe('Clarity Admin Study Material Format Matrix & Validation', () => {
  it('returns exact accepted extensions and format labels per material type', () => {
    expect(MAX_CLARITY_MATERIAL_UPLOAD_MB).toBe(25);

    const ppt = getMaterialTypeFormatSpec('PPT');
    expect(ppt.accept).toBe('.ppt,.pptx,.pdf');
    expect(ppt.extensions).toEqual(['.ppt', '.pptx', '.pdf']);

    const doc = getMaterialTypeFormatSpec('DOCUMENT');
    expect(doc.accept).toBe('.pdf,.doc,.docx,.txt');
    expect(doc.extensions).toEqual(['.pdf', '.doc', '.docx', '.txt']);

    const spec = getMaterialTypeFormatSpec('HARDWARE_SPEC');
    expect(spec.accept).toBe('.pdf,.doc,.docx,.ppt,.pptx,.csv,.xls,.xlsx');
    expect(spec.extensions).toContain('.csv');
    expect(spec.extensions).toContain('.xlsx');

    const video = getMaterialTypeFormatSpec('VIDEO');
    expect(video.accept).toBe('.mp4,.webm');
    expect(video.note).toContain('MOV');
    expect(video.note).toContain('25 MB');
  });

  it('validates files strictly against selected materialType, MIME, and 25 MB limit', () => {
    expect(
      validateClarityMaterialFile(
        {
          name: 'slides.pptx',
          size: 1024,
          type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        },
        'PPT'
      )
    ).toBeNull();

    // DOCX is allowed for DOCUMENT, rejected for PPT
    expect(
      validateClarityMaterialFile(
        {
          name: 'notes.docx',
          size: 1024,
          type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        },
        'PPT'
      )
    ).toContain('Unsupported file format ".docx"');

    expect(
      validateClarityMaterialFile({ name: 'readme.txt', size: 512, type: 'text/plain' }, 'DOCUMENT')
    ).toBeNull();

    expect(
      validateClarityMaterialFile(
        { name: 'pins.csv', size: 512, type: 'text/csv' },
        'HARDWARE_SPEC'
      )
    ).toBeNull();

    expect(
      validateClarityMaterialFile(
        {
          name: 'power.xlsx',
          size: 512,
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        },
        'HARDWARE_SPEC'
      )
    ).toBeNull();

    expect(
      validateClarityMaterialFile({ name: 'lesson.mp4', size: 2048, type: 'video/mp4' }, 'VIDEO')
    ).toBeNull();

    expect(
      validateClarityMaterialFile(
        { name: 'lesson.mov', size: 2048, type: 'video/quicktime' },
        'VIDEO'
      )
    ).toContain('MOV files are not supported');

    // Empty and oversized files fail cleanly
    expect(
      validateClarityMaterialFile(
        { name: 'empty.pdf', size: 0, type: 'application/pdf' },
        'DOCUMENT'
      )
    ).toContain('empty');

    expect(
      validateClarityMaterialFile(
        { name: 'huge.mp4', size: MAX_CLARITY_MATERIAL_UPLOAD_BYTES + 1, type: 'video/mp4' },
        'VIDEO'
      )
    ).toContain('25 MB');
  });

  it('checks compatibility when switching material types on an already staged upload', () => {
    expect(isUploadFormatCompatibleWithType('PPT', 'deck.pptx')).toBe(true);
    expect(isUploadFormatCompatibleWithType('VIDEO', 'deck.pptx')).toBe(false);
    expect(isUploadFormatCompatibleWithType('VIDEO', 'session.webm')).toBe(true);
    expect(isUploadFormatCompatibleWithType('HARDWARE_SPEC', 'telemetry.csv')).toBe(true);
  });
});

const f = (name: string) => ({ name });

describe('planBulkMaterialUploads', () => {
  it('makes one material per file and pairs same-name PDFs as the slide view', () => {
    const plan = planBulkMaterialUploads(
      [f('Week 1.pptx'), f('Week 1.pdf'), f('Week 2.pptx'), f('Handout.pdf')],
      'PPT'
    );
    expect(plan.map((p) => [p.file.name, p.pdfCopy?.name ?? null])).toEqual([
      ['Week 1.pptx', 'Week 1.pdf'],
      ['Week 2.pptx', null],
      ['Handout.pdf', null],
    ]);
  });

  it('does not pair for videos and keeps unmatched PDFs as their own material', () => {
    const plan = planBulkMaterialUploads([f('intro.mp4'), f('intro.pdf')], 'VIDEO');
    expect(plan.map((p) => [p.file.name, p.pdfCopy])).toEqual([
      ['intro.mp4', null],
      ['intro.pdf', null],
    ]);
  });

  it('pairs case-insensitively for hardware spreadsheets', () => {
    const plan = planBulkMaterialUploads([f('BOM.PDF'), f('bom.xlsx')], 'HARDWARE_SPEC');
    expect(plan).toHaveLength(1);
    expect(plan[0].file.name).toBe('bom.xlsx');
    expect(plan[0].pdfCopy?.name).toBe('BOM.PDF');
  });
});

describe('canHavePdfCopy', () => {
  it('only allows office formats on slide/document/hardware materials', () => {
    expect(canHavePdfCopy('PPT', 'PPTX')).toBe(true);
    expect(canHavePdfCopy('HARDWARE_SPEC', 'xls')).toBe(true);
    expect(canHavePdfCopy('DOCUMENT', 'PDF')).toBe(false);
    expect(canHavePdfCopy('VIDEO', 'DOCX')).toBe(false);
  });
});

describe('material file helpers', () => {
  it('builds a readable title from a file name', () => {
    expect(titleFromFileName('week_1-intro  deck.pptx')).toBe('week 1 intro deck');
  });

  it('accepts XLS for hardware specifications', () => {
    expect(
      validateClarityMaterialFile(
        { name: 'parts.xls', size: 10, type: 'application/vnd.ms-excel' },
        'HARDWARE_SPEC'
      )
    ).toBeNull();
    expect(validateClarityMaterialFile({ name: 'parts.xls', size: 10, type: '' }, 'PPT')).toMatch(
      /Unsupported file format/
    );
  });
});
