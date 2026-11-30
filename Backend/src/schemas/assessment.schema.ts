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
