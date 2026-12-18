/**
 * urlValidationSecurity.test.ts
 * ============================================================================
 * Automated backend P0 security tests for URL & scheme validation utilities
 * and Zod schemas (assignments, course materials, linked tools, Focus attachments,
 * and AI tool sources/reports).
 * ============================================================================
 */

import { describe, it, expect } from 'vitest';
import { validateSafeHttpUrl, validateSafeAttachmentOrHttpUrl } from '../../utils/urlValidation';
import {
  clarityAssignmentSubmitSchema,
  clarityAdminCreateMaterialSchema,
  clarityAdminLinkCourseToolSchema,
  clarityAdminCompleteStreamSchema,
} from '../../schemas/clarity.schema';
import { submitFocusTaskSchema, adminCreateFocusQuestionSchema } from '../../schemas/focus.schema';
import { registerSourceSchema, createToolReportSchema } from '../../schemas/wallet.schema';

describe('Backend URL & Scheme Validation Security', () => {
  it('accepts safe http/https URLs and rejects javascript:, data:, vbscript:, file:, and malformed URLs', () => {
    expect(validateSafeHttpUrl('https://docs.anthropic.com/claude').valid).toBe(true);
    expect(validateSafeHttpUrl('http://localhost:3000/docs').valid).toBe(true);

    for (const badUrl of [
      'javascript:alert(1)',
      'JAVASCRIPT:alert(document.domain)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      'file:///etc/passwd',
      'blob:https://aiims.app/123',
      'https://user:pass@example.com/path',
      'not-a-url',
      'https://example.com/\nLocation: evil',
    ]) {
      expect(validateSafeHttpUrl(badUrl).valid).toBe(false);
    }
  });

  it('permits safe internal Clarity/Focus resource paths while blocking traversal or other API routes', () => {
    expect(validateSafeAttachmentOrHttpUrl('/api/clarity/materials/mat-1/file').valid).toBe(true);
    expect(validateSafeAttachmentOrHttpUrl('/api/focus/attachments/key123').valid).toBe(true);
    expect(validateSafeAttachmentOrHttpUrl('https://cdn.example.com/guide.pdf').valid).toBe(true);

    expect(validateSafeAttachmentOrHttpUrl('/api/clarity/materials/../admin').valid).toBe(false);
    expect(validateSafeAttachmentOrHttpUrl('//evil.com/material.pdf').valid).toBe(false);
    expect(validateSafeAttachmentOrHttpUrl('/api/admin/users').valid).toBe(false);
    expect(validateSafeAttachmentOrHttpUrl('javascript:alert(1)').valid).toBe(false);
  });

  it('rejects javascript: and data: schemes across Clarity, Focus, and Wallet Zod schemas', () => {
    expect(
      clarityAssignmentSubmitSchema.safeParse({
        submissionText: 'Completed my prompt architecture analysis.',
        attachmentUrl: 'javascript:alert(1)',
      }).success
    ).toBe(false);

    expect(
      clarityAssignmentSubmitSchema.safeParse({
        submissionText: 'Completed my prompt architecture analysis.',
        attachmentUrl: 'https://github.com/student/aiims-project',
      }).success
    ).toBe(true);

    expect(
      clarityAdminCreateMaterialSchema.safeParse({
        courseId: 'course-1',
        materialType: 'DOCUMENT',
        title: 'Malicious Material',
        fileUrl: 'javascript:alert(1)',
      }).success
    ).toBe(false);

    expect(
      clarityAdminCreateMaterialSchema.safeParse({
        courseId: 'course-1',
        materialType: 'DOCUMENT',
        title: 'Valid Internal Material',
        fileUrl: '/api/clarity/materials/mat-123/file',
        externalUrl: 'https://platform.openai.com/docs',
      }).success
    ).toBe(true);

    expect(
      clarityAdminLinkCourseToolSchema.safeParse({
        toolName: 'Bad Tool',
        toolUrl: 'data:text/html,<script>alert(1)</script>',
      }).success
    ).toBe(false);

    expect(
      clarityAdminCompleteStreamSchema.safeParse({
        slug: 'ai-foundations',
        title: 'AI Foundations',
        category: 'Core AI',
        aiTools: [{ toolName: 'Bad', toolUrl: 'javascript:alert(1)' }],
      }).success
    ).toBe(false);

    expect(
      submitFocusTaskSchema.safeParse({
        assignmentId: 'assign-1',
        answer: 'Structured analytical response',
        attachments: [
          {
            attachmentId: 'att-1',
            originalFileName: 'report.pdf',
            objectKey: 'focus-attachments/u1/assign-1/report.pdf',
            mimeType: 'application/pdf',
            fileSizeBytes: 1024,
            publicUrl: 'javascript:alert(1)',
          },
        ],
      }).success
    ).toBe(false);

    expect(
      adminCreateFocusQuestionSchema.safeParse({
        topic: 'Prompt Engineering',
        level: 'Easy',
        title: 'Valid Question Title',
        promptText: 'Write a clear prompt that solves this scenario accurately.',
        testScenario: 'Scenario text describing the exact evaluation inputs.',
        expectedCriteria: ['Includes explicit role'],
        scoringRubric: [{ criterion: 'Clarity', maxScore: 50, description: 'Clear constraints' }],
        aiMetadata: { suggestedExternalToolUrl: 'javascript:alert(1)' },
      }).success
    ).toBe(false);

    expect(
      registerSourceSchema.safeParse({
        name: 'Feed',
        url: 'file:///etc/passwd',
        type: 'rss',
      }).success
    ).toBe(false);

    expect(
      createToolReportSchema.safeParse({
        reportCategory: 'LINK_BROKEN',
        description: 'Official link appears broken.',
        sourceUrl: 'javascript:alert(1)',
      }).success
    ).toBe(false);
  });
});
