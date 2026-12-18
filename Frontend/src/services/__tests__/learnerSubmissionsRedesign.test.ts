import { describe, it, expect } from 'vitest';
import {
  filterAndFormatRubricScores,
  extractEvaluatorFeedback,
  getSubmissionStatusInfo,
  TECHNICAL_METADATA_KEYS,
} from '../../components/clarity/LearnerSubmissionsSection';
import { SubmissionItem } from '../../types';

describe('LearnerSubmissionsSection Redesign & Evaluator Feedback Isolation', () => {
  describe('filterAndFormatRubricScores', () => {
    it('strictly filters out all internal technical metadata keys', () => {
      const rawScores = {
        topicId: 'clarity_eval_101',
        topic: 'AI Foundations',
        modelUsed: 'Anthropic Claude 3.5 Sonnet',
        aiOutput: '<!DOCTYPE html><html>...</html>',
        userPrompt: 'Create a responsive web app...',
        submittedAt: '2026-11-28T22:00:00.000Z',
        createdAt: '2026-11-28T22:00:00.000Z',
        executionTimeMs: 1420,
        accuracy: 4,
        critical_thinking: 5,
        clarity: 4,
        ai_application: 5,
      };

      const result = filterAndFormatRubricScores(rawScores as any);

      // Only the 4 legitimate criteria should remain
      expect(result.length).toBe(4);

      const keys = result.map((r) => r.id);
      expect(keys).toContain('accuracy');
      expect(keys).toContain('critical_thinking');
      expect(keys).toContain('clarity');
      expect(keys).toContain('ai_application');

      // None of the technical keys should be present
      expect(keys).not.toContain('topicId');
      expect(keys).not.toContain('modelUsed');
      expect(keys).not.toContain('aiOutput');
      expect(keys).not.toContain('userPrompt');
      expect(keys).not.toContain('submittedAt');
    });

    it('formats clean human-readable criteria labels', () => {
      const rawScores = {
        accuracy: 5,
        critical_thinking: 4,
        clarity: 4,
        ai_application: 5,
      };

      const result = filterAndFormatRubricScores(rawScores);

      const labelMap = Object.fromEntries(result.map((r) => [r.id, r.label]));
      expect(labelMap['accuracy']).toBe('Accuracy & Correctness');
      expect(labelMap['critical_thinking']).toBe('Critical Thinking & Edge Cases');
      expect(labelMap['clarity']).toBe('Clarity & Structure');
      expect(labelMap['ai_application']).toBe('AI Tool Application & Constraints');
    });

    it('excludes invalid non-numeric or out-of-bounds score values', () => {
      const rawScores = {
        accuracy: 'not-a-number',
        clarity: -1,
        depth: 9999, // out of bounds
        ai_application: 4,
      };

      const result = filterAndFormatRubricScores(rawScores as any);
      expect(result.length).toBe(1);
      expect(result[0].id).toBe('ai_application');
      expect(result[0].score).toBe(4);
      expect(result[0].maxScore).toBe(5);
      expect(result[0].percentage).toBe(80);
    });
  });

  describe('extractEvaluatorFeedback & Simplification Rule', () => {
    it('Simplification Rule: returns hasMeaningfulFeedback = false when only technical metadata exists', () => {
      const pendingSub: SubmissionItem = {
        _id: 'sub-001',
        taskId: 'clarity-task-1',
        taskTitle: 'Prompt Architecture',
        answerContent: 'Draft answer text...',
        status: 'submitted',
        revisionCount: 0,
        writtenFeedback: '', // Empty
        rubricScores: {
          // Only technical metadata stored on initial submission
          topicId: 'topic_clarity_1',
          modelUsed: 'Claude 3.5',
          aiOutput: 'Some generated output',
          userPrompt: 'Draft answer text...',
          submittedAt: '2026-11-28T22:00:00.000Z',
        } as any,
        learner: 'usr-1',
        submittedAt: '2026-11-28T22:00:00.000Z',
        createdAt: '2026-11-28T22:00:00.000Z',
        updatedAt: '2026-11-28T22:00:00.000Z',
      };

      const feedback = extractEvaluatorFeedback(pendingSub);

      // Simplification rule: MUST NOT display empty or technical feedback panel
      expect(feedback.hasMeaningfulFeedback).toBe(false);
      expect(feedback.writtenFeedback).toBeUndefined();
      expect(feedback.scoreSummary).toBeUndefined();
      expect(feedback.rubricCriteria.length).toBe(0);
    });

    it('calculates prominent evaluator score and extracts concise feedback when evaluated', () => {
      const evaluatedSub: SubmissionItem = {
        _id: 'sub-002',
        taskId: 'clarity-task-2',
        taskTitle: 'Hallucination Auditing',
        answerContent: 'Finalized prompt with negative constraints',
        status: 'accepted',
        revisionCount: 1,
        evaluatorName: 'Dr. Sarah Connor',
        writtenFeedback: 'Exceptional constraint modeling and clean output contract.',
        rubricScores: {
          accuracy: 5,
          critical_thinking: 4,
          clarity: 5,
          ai_application: 4,
          // Technical fields present in database should be filtered out
          modelUsed: 'Claude 3.5',
          submittedAt: '2026-11-28T22:00:00.000Z',
        } as any,
        strengths: ['Robust boundary criteria', 'Precise system persona'] as any,
        suggestions: ['Consider adding unit test synthesis'] as any,
        learner: 'usr-1',
        submittedAt: '2026-11-28T22:00:00.000Z',
        createdAt: '2026-11-28T22:00:00.000Z',
        updatedAt: '2026-11-28T22:00:00.000Z',
      };

      const feedback = extractEvaluatorFeedback(evaluatedSub);

      expect(feedback.hasMeaningfulFeedback).toBe(true);
      expect(feedback.evaluatorName).toBe('Dr. Sarah Connor');
      expect(feedback.writtenFeedback).toBe(
        'Exceptional constraint modeling and clean output contract.'
      );

      // Prominent score check: 5 + 4 + 5 + 4 = 18 / 20 = 90%
      expect(feedback.scoreSummary).toBeDefined();
      expect(feedback.scoreSummary?.earned).toBe(18);
      expect(feedback.scoreSummary?.max).toBe(20);
      expect(feedback.scoreSummary?.percentage).toBe(90);
      expect(feedback.scoreSummary?.formatted).toBe('18 / 20');

      // Strengths & Suggestions check
      expect(feedback.strengths).toEqual(['Robust boundary criteria', 'Precise system persona']);
      expect(feedback.suggestions).toEqual(['Consider adding unit test synthesis']);

      // 4 clean criteria without metadata
      expect(feedback.rubricCriteria.length).toBe(4);
      expect(
        feedback.rubricCriteria.every((c) => !TECHNICAL_METADATA_KEYS.has(c.id.toLowerCase()))
      ).toBe(true);
    });
  });

  describe('getSubmissionStatusInfo', () => {
    it('returns appropriate status badges for modern SaaS design', () => {
      const accepted = getSubmissionStatusInfo('accepted');
      expect(accepted.label).toBe('Evaluated · Approved');
      expect(accepted.variant).toBe('success');

      const feedbackGiven = getSubmissionStatusInfo('feedback_given');
      expect(feedbackGiven.label).toBe('Evaluated');
      expect(feedbackGiven.variant).toBe('primary');

      const revision = getSubmissionStatusInfo('revision_requested');
      expect(revision.label).toBe('Revision Needed');
      expect(revision.variant).toBe('coral');

      const inReview = getSubmissionStatusInfo('in_review');
      expect(inReview.label).toBe('Awaiting Review');
      expect(inReview.variant).toBe('warning');

      const submitted = getSubmissionStatusInfo('submitted');
      expect(submitted.label).toBe('Awaiting Review');
      expect(submitted.variant).toBe('warning');
    });
  });
});
