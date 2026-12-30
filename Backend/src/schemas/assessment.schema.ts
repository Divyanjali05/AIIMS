import { z } from 'zod';

export const submitAssessmentSchema = z.object({
  answers: z
    .record(
      z.string(),
      z.union([z.string(), z.number(), z.array(z.string()), z.boolean(), z.null()])
    )
    .optional()
    .default({}),
  scores: z.record(z.string(), z.unknown()).optional(),
  attemptId: z.string().optional(),
  idempotencyKey: z.string().optional(),
});

export type SubmitAssessmentInput = z.infer<typeof submitAssessmentSchema>;

/** Unfinished answers saved to the account so they follow the learner to another device. */
export const assessmentProgressSchema = z.object({
  answers: z
    .record(
      z.string().regex(/^\d{1,3}$/),
      z.union([
        z.string().max(5000),
        z.number().finite(),
        z.array(z.string().max(300)).max(20),
        z.boolean(),
        z.null(),
      ])
    )
    .refine((answers) => Object.keys(answers).length <= 100, 'Too many answers'),
  currentQuestionIndex: z.number().int().min(0).max(99).optional(),
});

export type AssessmentProgressInput = z.infer<typeof assessmentProgressSchema>;
