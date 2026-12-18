import { z } from 'zod';
import {
  createOptionalSafeAttachmentUrlSchema,
  createOptionalSafeHttpUrlSchema,
} from '../utils/urlValidation';

export const startFocusSessionSchema = z.object({
  trackTitle: z.string().trim().max(100).optional(),
  intention: z.string().trim().max(300).optional(),
  focusDurationMinutes: z.number().int().min(1).max(180).optional(),
  breakDurationMinutes: z.number().int().min(1).max(60).optional(),
  enableLongBreak: z.boolean().optional(),
  longBreakDurationMinutes: z.number().int().min(1).max(60).optional(),
  longBreakInterval: z.number().int().min(1).max(12).optional(),
  soundEnabled: z.boolean().optional(),
});

export const pauseFocusSessionSchema = z.object({
  sessionId: z.string().trim().optional(),
});

export const resumeFocusSessionSchema = z.object({
  sessionId: z.string().trim().optional(),
});

export const completeFocusPeriodSchema = z.object({
  sessionId: z.string().trim().optional(),
});

export const startBreakPeriodSchema = z.object({
  sessionId: z.string().trim().optional(),
  forceLongBreak: z.boolean().optional(),
});

export const abandonFocusSessionSchema = z.object({
  sessionId: z.string().trim().optional(),
});

export const updateFocusConfigSchema = z.object({
  focusDurationMinutes: z.number().int().min(1).max(180),
  breakDurationMinutes: z.number().int().min(1).max(60),
  enableLongBreak: z.boolean().optional(),
  longBreakDurationMinutes: z.number().int().min(1).max(60).optional(),
  longBreakInterval: z.number().int().min(1).max(12).optional(),
  soundEnabled: z.boolean().optional(),
});

export type StartFocusSessionInput = z.infer<typeof startFocusSessionSchema>;
export type UpdateFocusConfigInput = z.infer<typeof updateFocusConfigSchema>;

// ============================================================================
// Phase 5: Timed Focus Practice Task & Challenge Schemas
// ============================================================================

export const focusCategoryEnum = z.enum([
  'Prompt Engineering',
  'Evaluation & Auditing',
  'Agentic Systems',
]);

export const focusLevelEnum = z.enum(['Easy', 'Medium', 'Hard']);

export const startFocusTaskSchema = z.object({
  category: focusCategoryEnum,
  level: focusLevelEnum,
  questionId: z.string().trim().optional(),
});

export const uploadFocusAttachmentSchema = z.object({
  assignmentId: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{1,128}$/, 'Valid assignmentId is required')
    .optional(),
  fileName: z.string().trim().min(1).max(200).optional(),
  originalFileName: z.string().trim().min(1).max(200).optional(),
  mimeType: z.string().trim().min(1).max(120).optional(),
  fileBase64: z
    .string()
    .max(15 * 1024 * 1024)
    .optional(),
  content: z
    .string()
    .max(10 * 1024 * 1024)
    .optional(),
});

export const submitFocusTaskSchema = z.object({
  assignmentId: z.string().trim().min(1, 'assignmentId is required'),
  answer: z.string().trim().min(1, 'Answer content cannot be empty'),
  timeTakenSeconds: z.number().int().min(0).optional().default(0),
  attachments: z
    .array(
      z.object({
        attachmentId: z.string(),
        originalFileName: z.string(),
        objectKey: z.string(),
        mimeType: z.string(),
        fileSizeBytes: z.number(),
        publicUrl: createOptionalSafeAttachmentUrlSchema('Attachment publicUrl', 1000),
      })
    )
    .optional()
    .default([]),
  idempotencyKey: z.string().trim().optional(),
});

export const adminCreateFocusQuestionSchema = z.object({
  topic: focusCategoryEnum,
  level: focusLevelEnum,
  title: z.string().trim().min(3, 'Title must be at least 3 characters'),
  promptText: z.string().trim().min(10, 'Prompt text must be at least 10 characters'),
  hint: z.string().trim().optional(),
  testScenario: z.string().trim().min(10, 'Test scenario must be at least 10 characters'),
  expectedCriteria: z.array(z.string().trim()).min(1, 'At least 1 expected criterion is required'),
  scoringRubric: z
    .array(
      z.object({
        criterion: z.string().trim(),
        maxScore: z.number().int().min(1),
        description: z.string().trim(),
      })
    )
    .min(1, 'At least 1 rubric criterion is required'),
  aiMetadata: z
    .object({
      learningObjective: z.string().optional(),
      expectedAnswerFormat: z.string().optional(),
      suggestedExternalTool: z.string().optional(),
      suggestedExternalToolUrl: z.union([
        z.literal(''),
        createOptionalSafeHttpUrlSchema('Suggested external tool URL', 1000),
      ]),
      durationSeconds: z.number().int().optional(),
      module: z.string().optional(),
    })
    .optional(),
  status: z.enum(['APPROVED', 'DRAFT', 'REVIEW', 'REJECTED']).optional().default('DRAFT'),
  reviewNotes: z.string().trim().optional(),
});

export const adminUpdateFocusStatusSchema = z.object({
  status: z.enum(['APPROVED', 'DRAFT', 'REVIEW', 'REJECTED']),
  reviewNotes: z.string().trim().optional(),
});

export type StartFocusTaskInput = z.infer<typeof startFocusTaskSchema>;
export type SubmitFocusTaskInput = z.infer<typeof submitFocusTaskSchema>;
export type AdminCreateFocusQuestionInput = z.infer<typeof adminCreateFocusQuestionSchema>;
export type AdminUpdateFocusStatusInput = z.infer<typeof adminUpdateFocusStatusSchema>;

export const focusSetProgressSchema = z.object({
  answers: z.record(z.string(), z.string()).optional(),
  markedForReview: z.array(z.string().trim()).optional(),
  currentQuestionIndex: z.number().int().min(0).max(50).optional(),
});

export const focusSetSubmitSchema = z.object({
  answers: z.record(z.string(), z.string()).optional(),
  markedForReview: z.array(z.string().trim()).optional(),
  timedOut: z.boolean().optional().default(false),
  idempotencyKey: z.string().trim().max(128).optional(),
});

export const adminUpsertFocusSetSchema = z.object({
  id: z.string().trim().optional(),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(100)
    .regex(/^[a-z0-9-]+$/)
    .optional(),
  setNumber: z.number().int().min(1),
  difficulty: focusLevelEnum,
  category: z.string().trim().min(2).max(120).optional().default('General Practice'),
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().max(2000).optional().default(''),
  durationSeconds: z.number().int().min(60).max(7200).optional(),
  passingScore: z.number().int().min(1).max(100).optional().default(60),
  isPublished: z.boolean().optional(),
});

export const adminToggleFocusSetPublishSchema = z.object({
  isPublished: z.boolean(),
});

export const adminUpsertFocusSetQuestionSchema = z.object({
  id: z.string().trim().optional(),
  questionId: z.string().trim().optional().nullable(),
  questionType: z.enum(['PROMPT', 'MCQ']).default('MCQ'),
  difficulty: focusLevelEnum.optional(),
  domain: z.string().trim().max(120).optional(),
  status: z.enum(['APPROVED', 'DRAFT', 'PENDING', 'REJECTED']).optional(),
  title: z.string().trim().min(3).max(200),
  promptText: z.string().trim().min(5).max(8000),
  instructions: z.string().trim().max(8000).optional().default(''),
  hint: z.string().trim().max(2000).optional().nullable(),
  options: z
    .array(z.object({ id: z.string().trim().min(1), label: z.string().trim().min(1) }))
    .optional()
    .default([]),
  correctOptionId: z.string().trim().optional().nullable(),
  explanation: z.string().trim().max(4000).optional().default(''),
  expectedCriteria: z.array(z.string().trim()).optional().default([]),
  scoringRubric: z
    .array(
      z.object({
        criterion: z.string().trim().min(1),
        maxScore: z.number().int().min(1),
        description: z.string().trim().min(1),
      })
    )
    .optional()
    .default([]),
  maxScore: z.number().int().min(1).max(1000).optional().default(100),
  sortOrder: z.number().int().min(1).max(100).optional().default(1),
});

export const adminSaveFocusQuestionBankSchema = z.object({
  id: z.string().trim().optional(),
  questionId: z.string().trim().optional(),
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().min(5).max(8000),
  instructions: z.string().trim().max(8000).optional().default(''),
  difficulty: focusLevelEnum,
  domain: z.string().trim().min(2).max(120),
  questionType: z.enum(['PROMPT', 'MCQ']).default('MCQ'),
  options: z
    .array(z.object({ id: z.string().trim().min(1), label: z.string().trim().min(1) }))
    .optional()
    .default([]),
  correctOptionId: z.string().trim().optional().nullable(),
  explanation: z.string().trim().max(4000).optional().default(''),
  expectedCriteria: z.array(z.string().trim()).optional().default([]),
  scoringRubric: z
    .array(
      z.object({
        criterion: z.string().trim().min(1),
        maxScore: z.number().int().min(1),
        description: z.string().trim().min(1),
      })
    )
    .optional()
    .default([]),
  hint: z.string().trim().max(2000).optional().nullable(),
  status: z.enum(['APPROVED', 'DRAFT', 'PENDING', 'REJECTED']).optional(),
  setId: z.string().trim().optional().nullable(),
});

export const adminAttachQuestionsToSetSchema = z.object({
  questionIds: z.array(z.string().trim().min(1)).min(1).max(20),
});

export const adminReorderFocusSetSchema = z.object({
  orderedItemIds: z.array(z.string().trim().min(1)).min(1).max(50),
});

export const adminStructuredImportCandidateSchema = z.object({
  title: z.string().trim().max(240).optional().default(''),
  description: z.string().trim().max(8000).optional().default(''),
  instructions: z.string().trim().max(8000).optional().default(''),
  difficulty: z
    .union([focusLevelEnum, z.literal('')])
    .optional()
    .default(''),
  domain: z.string().trim().max(120).optional().default(''),
  questionType: z.enum(['PROMPT', 'MCQ']).optional().default('MCQ'),
  options: z
    .array(
      z.object({
        id: z.string().trim().max(16),
        label: z.string().trim().max(1000),
      })
    )
    .optional()
    .default([]),
  correctOptionId: z.string().trim().max(16).optional().nullable().default(null),
  explanation: z.string().trim().max(4000).optional().default(''),
  expectedCriteria: z.array(z.string().trim().max(1000)).optional().default([]),
  scoringRubric: z
    .array(
      z.object({
        criterion: z.string().trim().min(1),
        maxScore: z.number().int().min(1),
        description: z.string().trim().min(1),
      })
    )
    .optional()
    .default([]),
  hint: z.string().trim().max(2000).optional().nullable(),
  status: z.enum(['APPROVED', 'DRAFT', 'PENDING', 'REJECTED']).optional().default('DRAFT'),
  warnings: z.array(z.string().trim()).optional().default([]),
});

export const adminBulkImportSchema = z.union([
  z.object({
    format: z.enum(['csv', 'json']),
    content: z.string().min(1).max(5_000_000),
    targetSetId: z.string().trim().optional().nullable(),
  }),
  z.object({
    format: z.literal('structured'),
    questions: z.array(adminStructuredImportCandidateSchema).min(1).max(5000),
    targetSetId: z.string().trim().optional().nullable(),
  }),
]);

export const adminBulkImportConfirmSchema = z.union([
  z.object({
    format: z.enum(['csv', 'json']),
    content: z.string().min(1).max(5_000_000),
    targetSetId: z.string().trim().optional().nullable(),
  }),
  z.object({
    questions: z.array(adminStructuredImportCandidateSchema).min(1).max(5000),
    sourceFormat: z.string().trim().max(40).optional(),
    fileName: z.string().trim().max(240).optional(),
    targetSetId: z.string().trim().optional().nullable(),
  }),
]);
