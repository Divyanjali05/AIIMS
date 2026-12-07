import { z } from 'zod';

export const createSubmissionSchema = z
  .object({
    taskId: z.string().trim().min(1, 'Valid taskId is required').max(100),
    taskTitle: z.string().trim().max(200).optional(),
    module: z.string().trim().max(50).optional(),
    topicId: z.string().trim().max(100).optional(),
    topic: z.string().trim().max(200).optional(),
    answerContent: z
      .string()
      .trim()
      .min(10, 'Answer content must be at least 10 characters')
      .max(50000)
      .optional(),
    userPrompt: z.string().trim().max(5000).optional(),
    aiResponse: z.string().trim().max(50000).optional(),
    aiOutput: z.string().trim().max(50000).optional(),
    modelUsed: z.string().trim().max(100).optional(),
    executionTimeMs: z.number().optional(),
    promptHistory: z.array(z.any()).optional(),
    selfReflection: z.string().trim().max(5000).optional(),
  })
  .refine(
    (data) =>
      Boolean(
        (data.answerContent && data.answerContent.length >= 10) ||
        (data.userPrompt && data.userPrompt.length >= 10)
      ),
    { message: 'Valid submission content is required (answerContent or userPrompt).' }
  );

export const resubmitTaskSchema = z
  .object({
    answerContent: z.string().trim().min(10).max(50000).optional(),
    userPrompt: z.string().trim().max(5000).optional(),
    aiResponse: z.string().trim().max(20000).optional(),
    selfReflection: z.string().trim().max(5000).optional(),
  })
  .refine(
    (data) =>
      Boolean(
        (data.answerContent && data.answerContent.length >= 10) ||
        (data.userPrompt && data.userPrompt.length >= 10)
      ),
    { message: 'Valid resubmission content is required.' }
  );

export const evaluatorReviewSchema = z.object({
  scores: z.object({
    technicalCorrectness: z.number().int().min(1).max(5),
    promptEngineering: z.number().int().min(1).max(5),
    safetyEthics: z.number().int().min(1).max(5),
    practicalUtility: z.number().int().min(1).max(5),
  }),
  feedback: z.string().trim().min(5, 'Feedback must be at least 5 characters').max(5000),
  status: z.enum(['ACCEPTED', 'REVISION_REQUESTED']),
});

const rubricScoreCriterionSchema = z.object({
  clarity: z.number().int().min(1).max(5),
  logical_structure: z.number().int().min(1).max(5),
  constraint_handling: z.number().int().min(1).max(5),
  practical_ai: z.number().int().min(1).max(5),
  output_quality: z.number().int().min(1).max(5),
});

export const adminCorrectSubmissionSchema = z
  .object({
    rubricScores: rubricScoreCriterionSchema.optional(),
    scores: rubricScoreCriterionSchema.optional(),
    score: z.number().finite().min(0).max(100).optional(),
    writtenFeedback: z.string().trim().min(3).max(8000).optional(),
    feedback: z.string().trim().min(3).max(8000).optional(),
    strengths: z.string().trim().max(4000).optional(),
    improvements: z.string().trim().max(4000).optional(),
    decision: z
      .enum(['finalized', 'accepted', 'reviewed', 'revision_requested'])
      .optional()
      .default('finalized'),
    correctionReason: z
      .string()
      .trim()
      .min(5, 'Correction reason must be at least 5 characters.')
      .max(1000),
    expectedVersion: z.number().int().min(0).optional(),
  })
  .refine((data) => Boolean(data.rubricScores || data.scores || data.score !== undefined), {
    message: 'Either complete rubricScores or a valid numeric score (0-100) is required.',
  })
  .refine(
    (data) =>
      Boolean(
        (data.writtenFeedback && data.writtenFeedback.length >= 3) ||
        (data.feedback && data.feedback.length >= 3)
      ),
    {
      message: 'Written feedback (at least 3 characters) is required for an evaluation correction.',
    }
  );
