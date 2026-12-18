import { z } from 'zod';
import {
  createOptionalSafeAttachmentUrlSchema,
  createOptionalSafeHttpUrlSchema,
  createRequiredSafeHttpUrlSchema,
} from '../utils/urlValidation';

export const clarityRunSchema = z.object({
  assignmentId: z.string().trim().optional(),
  topic: z.string().trim().optional(),
  difficulty: z.string().trim().optional(),
  taskTitle: z.string().trim().optional(),
  taskObjective: z.string().trim().optional(),
  userPrompt: z
    .string()
    .trim()
    .min(1, 'Prompt cannot be empty')
    .max(5000, 'Prompt exceeds maximum limit of 5,000 characters'),
  contextData: z.string().trim().max(10000).optional(),
  idempotencyKey: z.string().trim().max(128).optional(),
});

export const claritySubmitSchema = z.object({
  assignmentId: z.string().trim().min(1, 'assignmentId cannot be empty'),
  answer: z
    .string()
    .trim()
    .min(1, 'Submission answer cannot be empty')
    .max(5000, 'Answer exceeds maximum limit of 5,000 characters'),
  timeTakenSeconds: z.number().int().min(0).max(86400).optional().default(0),
  idempotencyKey: z.string().trim().max(128).optional(),
});

export const clarityStartAttemptSchema = z.object({
  questionId: z.string().trim().min(1, 'questionId cannot be empty'),
});

const clarityQuestionOptionSchema = z.object({
  id: z.string().trim().min(1, 'Option ID is required').max(16),
  label: z.string().trim().min(1, 'Option text cannot be empty').max(1000),
});

const clarityRubricItemSchema = z.object({
  criterion: z.string().trim().min(1),
  maxScore: z.number().int().positive(),
  description: z.string().trim().min(1),
});

const clarityAdminBaseQuestionSchema = z.object({
  questionId: z.string().trim().min(1).optional(),
  topic: z.string().trim().min(1, 'topic is required'),
  level: z.enum(['Easy', 'Medium', 'Hard']),
  track: z.enum(['General', 'Coder']).optional().default('General'),
  questionType: z.enum(['PROMPT', 'MCQ', 'PRACTICAL']).optional().default('PROMPT'),
  title: z.string().trim().min(3, 'title must have at least 3 characters'),
  promptText: z.string().trim().min(10, 'promptText must have at least 10 characters'),
  hint: z.string().trim().optional(),
  testScenario: z.string().trim().optional().default(''),
  expectedCriteria: z.array(z.string().trim().min(1)).optional().default([]),
  scoringRubric: z.array(clarityRubricItemSchema).optional().default([]),
  options: z.array(clarityQuestionOptionSchema).optional().default([]),
  correctOptionId: z.string().trim().min(1).optional(),
  explanation: z.string().trim().max(4000).optional().default(''),
  status: z.enum(['DRAFT', 'REVIEW', 'APPROVED', 'REJECTED', 'ACTIVE']).optional().default('DRAFT'),
  source: z.enum(['Human', 'AI']).optional().default('Human'),
  aiMetadata: z.record(z.string(), z.unknown()).optional(),
  reviewNotes: z.string().trim().optional(),
});

export const clarityAdminCreateQuestionSchema = clarityAdminBaseQuestionSchema.superRefine(
  (data, ctx) => {
    if (data.questionType === 'MCQ') {
      if (!data.options || data.options.length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['options'],
          message: 'MCQ questions require options (A–D) with non-empty text.',
        });
      } else {
        const optionIds = data.options.map((o) => o.id);
        if (new Set(optionIds).size !== optionIds.length) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['options'],
            message: 'MCQ option identifiers must be unique.',
          });
        }
        if (!data.correctOptionId || !optionIds.includes(data.correctOptionId)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['correctOptionId'],
            message: 'correctOptionId must match one of the provided MCQ options.',
          });
        }
      }
      if (!data.explanation || data.explanation.trim().length < 3) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['explanation'],
          message: 'MCQ questions require an answer explanation (at least 3 characters).',
        });
      }
      return;
    }

    if (!data.testScenario || data.testScenario.trim().length < 10) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['testScenario'],
        message: 'testScenario must have at least 10 characters',
      });
    }
    if (!data.expectedCriteria || data.expectedCriteria.length < 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['expectedCriteria'],
        message: 'At least 1 expected criterion is required',
      });
    }
    if (!data.scoringRubric || data.scoringRubric.length < 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['scoringRubric'],
        message: 'At least 1 rubric criterion is required',
      });
    }
  }
);

export const clarityAdminUpdateQuestionSchema = clarityAdminBaseQuestionSchema.partial();

export const clarityAdminUpdateStatusSchema = z.object({
  status: z.enum(['DRAFT', 'REVIEW', 'APPROVED', 'REJECTED', 'ACTIVE']),
  note: z.string().trim().max(1000).optional(),
});

export const clarityProgressionConfigSchema = z
  .object({
    upwardThreshold: z
      .number()
      .min(50, 'upwardThreshold must be at least 50')
      .max(100, 'upwardThreshold cannot exceed 100'),
    consecutiveRequired: z
      .number()
      .int()
      .min(1, 'consecutiveRequired must be at least 1')
      .max(10, 'consecutiveRequired cannot exceed 10'),
    downwardThreshold: z
      .number()
      .min(0, 'downwardThreshold cannot be negative')
      .max(100, 'downwardThreshold cannot exceed 100'),
  })
  .refine((data) => data.downwardThreshold < data.upwardThreshold, {
    message: 'downwardThreshold must be strictly less than upwardThreshold',
    path: ['downwardThreshold'],
  });

export const clarityRecordProgressSchema = z.object({
  streamId: z.string().trim().min(1),
  courseId: z.string().trim().min(1),
  levelId: z.string().trim().optional(),
  lastMaterialId: z.string().trim().optional(),
  lastQuestionId: z.string().trim().optional(),
  markMaterialCompletedId: z.string().trim().optional(),
  status: z.enum(['in_progress', 'completed']).optional(),
});

export const clarityQuizAttemptSchema = z.object({
  answers: z.record(z.string(), z.string()),
});

export const clarityAssignmentSubmitSchema = z.object({
  submissionText: z
    .string()
    .trim()
    .min(5, 'Please write a meaningful response (min 5 characters)')
    .max(15000),
  attachmentUrl: z.union([
    z.literal(''),
    createOptionalSafeAttachmentUrlSchema('Attachment URL', 1000),
  ]),
});

/** Lowercase words separated by single hyphens: no leading, trailing, or repeated hyphens. */
export const CLARITY_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const CLARITY_SLUG_MESSAGE =
  'Slug must use lowercase letters and numbers separated by single hyphens, with no hyphen at the start or end';

export const clarityAdminUpsertStreamSchema = z.object({
  slug: z.string().trim().min(2).max(80).regex(CLARITY_SLUG_PATTERN, CLARITY_SLUG_MESSAGE),
  title: z.string().trim().min(2).max(120),
  tagline: z.string().trim().max(240).optional().default(''),
  description: z.string().trim().max(2000).optional().default(''),
  category: z.string().trim().min(2).max(80).optional().default('Artificial Intelligence'),
  iconKey: z.string().trim().max(40).optional().default('brain'),
  accentColor: z.string().trim().max(30).optional().default('#2563eb'),
  sortOrder: z.number().int().min(1).max(999).optional().default(1),
  isPublished: z.boolean().optional().default(true),
  isActive: z.boolean().optional().default(true),
});

export const clarityAdminUpsertCourseSchema = z.object({
  streamId: z.string().trim().min(1),
  slug: z.string().trim().min(2).max(100).regex(CLARITY_SLUG_PATTERN, CLARITY_SLUG_MESSAGE),
  title: z.string().trim().min(3).max(160),
  subtitle: z.string().trim().max(240).optional().default(''),
  description: z.string().trim().max(3000).optional().default(''),
  estimatedHours: z.number().int().min(1).max(500).optional().default(6),
  sortOrder: z.number().int().min(1).max(999).optional().default(1),
  isPublished: z.boolean().optional().default(true),
  isActive: z.boolean().optional().default(true),
});

export const clarityAdminCreateMaterialSchema = z.object({
  courseId: z.string().trim().min(1),
  levelId: z.string().trim().optional().nullable(),
  materialType: z.enum(['PPT', 'DOCUMENT', 'HARDWARE_SPEC', 'VIDEO']),
  title: z.string().trim().min(2).max(200),
  description: z.string().trim().max(2000).optional().default(''),
  fileFormat: z.string().trim().min(1).max(30).optional().default('PDF'),
  fileUrl: createOptionalSafeAttachmentUrlSchema('Material file URL', 1000),
  storageKey: z.string().trim().max(300).optional().nullable(),
  originalFileName: z.string().trim().max(240).optional().nullable(),
  mimeType: z.string().trim().max(200).optional().nullable(),
  fileSizeBytes: z.number().int().positive().optional().nullable(),
  uploadedAt: z.string().trim().max(60).optional().nullable(),
  /** Uploaded PDF copy of a PPTX/DOCX/XLSX, shown page by page to students */
  previewStorageKey: z.string().trim().max(300).optional().nullable(),
  previewFileSizeBytes: z.number().int().positive().optional().nullable(),
  externalUrl: createOptionalSafeHttpUrlSchema('External URL', 1000),
  contentBody: z.string().trim().max(25000).optional().nullable(),
  durationLabel: z.string().trim().max(60).optional().nullable(),
  sortOrder: z.number().int().min(1).max(999).optional().default(1),
  isPublished: z.boolean().optional().default(true),
});

export const clarityAdminUpdateMaterialSchema = z.object({
  materialType: z
    .enum(['PPT', 'DOCUMENT', 'HARDWARE_SPEC', 'VIDEO', 'PDF', 'DOC', 'NOTES', 'SUMMARY', 'LINK'])
    .optional(),
  title: z.string().trim().min(2).max(200).optional(),
  description: z.string().trim().max(2000).optional(),
  fileFormat: z.string().trim().max(20).optional(),
  storageKey: z.string().trim().max(500).optional().nullable(),
  originalFileName: z.string().trim().max(240).optional().nullable(),
  mimeType: z.string().trim().max(200).optional().nullable(),
  fileSizeBytes: z.number().int().positive().optional().nullable(),
  uploadedAt: z.string().trim().max(60).optional().nullable(),
  previewStorageKey: z.string().trim().max(500).optional().nullable(),
  previewFileSizeBytes: z.number().int().positive().optional().nullable(),
  externalUrl: createOptionalSafeHttpUrlSchema('External URL', 1000),
  contentBody: z.string().trim().max(25000).optional().nullable(),
  durationLabel: z.string().trim().max(60).optional().nullable(),
  sortOrder: z.number().int().min(1).max(999).optional(),
  isPublished: z.boolean().optional(),
});

export const clarityAdminUpdateCourseToolSchema = z.object({
  toolName: z.string().trim().min(1, 'Tool Name is required').max(120).optional(),
  toolUrl: createRequiredSafeHttpUrlSchema('Tool Hyperlink URL', 1000).optional(),
  roleInCourse: z.string().trim().max(120).optional(),
  usageNotes: z.string().trim().max(500).optional(),
  sortOrder: z.number().int().min(1).max(999).optional(),
  isPublished: z.boolean().optional(),
});

export const clarityAdminCompleteMaterialItemSchema = z.object({
  id: z.string().trim().optional().nullable(),
  materialType: z
    .enum(['VIDEO', 'PPT', 'PDF', 'DOC', 'NOTES', 'SUMMARY', 'LINK'])
    .optional()
    .default('PDF'),
  title: z.string().trim().min(2, 'Material Title must be at least 2 characters').max(200),
  description: z.string().trim().max(2000).optional().default(''),
  fileFormat: z.string().trim().max(20).optional().default('PDF'),
  fileUrl: createOptionalSafeAttachmentUrlSchema('Material file URL', 1000),
  storageKey: z.string().trim().max(500).optional().nullable(),
  originalFileName: z.string().trim().max(240).optional().nullable(),
  mimeType: z.string().trim().max(200).optional().nullable(),
  fileSizeBytes: z.number().int().positive().optional().nullable(),
  uploadedAt: z.string().trim().max(60).optional().nullable(),
  externalUrl: createOptionalSafeHttpUrlSchema('External URL', 1000),
  contentBody: z.string().trim().max(25000).optional().nullable(),
  durationLabel: z.string().trim().max(60).optional().nullable(),
  isPublished: z.boolean().optional(),
});

export const clarityAdminCompleteToolItemSchema = z.object({
  id: z.string().trim().optional().nullable(),
  toolName: z.string().trim().min(1, 'Tool Name is required').max(120),
  toolUrl: createRequiredSafeHttpUrlSchema('Tool Hyperlink URL', 1000),
  roleInCourse: z.string().trim().max(120).optional().default('Recommended Tool'),
  usageNotes: z.string().trim().max(500).optional().default(''),
  isPublished: z.boolean().optional(),
});

export const clarityAdminCompleteStreamSchema = z.object({
  streamId: z.string().trim().optional().nullable(),
  slug: z
    .string()
    .trim()
    .min(2, 'Stream slug must be at least 2 characters')
    .max(120)
    .regex(CLARITY_SLUG_PATTERN, CLARITY_SLUG_MESSAGE),
  title: z.string().trim().min(2, 'Stream name must be at least 2 characters').max(160),
  tagline: z.string().trim().max(240).optional().default(''),
  description: z.string().trim().max(4000).optional().default(''),
  category: z.string().trim().min(2, 'Category / Domain is required').max(100),
  iconKey: z.string().trim().max(60).optional().default('Layers'),
  accentColor: z.string().trim().max(40).optional().default('#6366f1'),
  estimatedHours: z.number().int().min(1).max(200).optional().default(4),
  sortOrder: z.number().int().min(1).max(999).optional().default(1),
  isPublished: z.boolean().optional().default(false),
  materials: z.array(clarityAdminCompleteMaterialItemSchema).optional(),
  aiTools: z.array(clarityAdminCompleteToolItemSchema).optional(),
});

export const clarityAdminLinkCourseToolSchema = z
  .object({
    toolName: z.string().trim().min(1, 'Tool Name is required').max(120).optional(),
    toolUrl: createRequiredSafeHttpUrlSchema('Tool Hyperlink URL', 1000).optional(),
    toolId: z.string().trim().min(1).optional(),
    roleInCourse: z.string().trim().max(120).optional().default('Recommended Tool'),
    usageNotes: z.string().trim().max(500).optional().default(''),
    sortOrder: z.number().int().min(1).max(999).optional().default(1),
  })
  .refine((data) => Boolean((data.toolName && data.toolUrl) || data.toolId), {
    message: 'Tool Name and Tool Hyperlink URL are required.',
  });

export const clarityAdminCreateQuizSchema = z.object({
  courseId: z.string().trim().min(1),
  levelId: z.string().trim().optional().nullable(),
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().max(2000).optional().default(''),
  passingScore: z.number().int().min(1).max(100).optional().default(60),
  isOptional: z.boolean().optional().default(true),
  isPublished: z.boolean().optional().default(true),
  questions: z
    .array(
      z.object({
        questionText: z.string().trim().min(3),
        options: z
          .array(z.object({ id: z.string().trim().min(1), label: z.string().trim().min(1) }))
          .min(2),
        correctOptionId: z.string().trim().min(1),
        explanation: z.string().trim().optional().default(''),
        points: z.number().int().positive().optional().default(1),
      })
    )
    .min(1),
});

export const clarityAdminCreateAssignmentSchema = z.object({
  courseId: z.string().trim().min(1),
  levelId: z.string().trim().optional().nullable(),
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().max(2000).optional().default(''),
  instructions: z.string().trim().min(5).max(10000),
  deliverableFormat: z.string().trim().max(120).optional().default('Markdown / Document / Link'),
  maxScore: z.number().int().min(1).max(1000).optional().default(100),
  isPublished: z.boolean().optional().default(true),
});

export const clarityAdminMapLevelQuestionsSchema = z.object({
  questionIds: z.array(z.string().trim().min(1)).min(1),
});
