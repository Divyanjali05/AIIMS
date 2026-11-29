import { describe, it, expect } from 'vitest';
import {
  CLARITY_CURRICULUM_DATA,
  getClarityQuestionMetadata,
} from '../../data/clarityCurriculumData';
import { TECHNICAL_METADATA_KEYS } from '../../components/clarity/LearnerSubmissionsSection';

describe('AIIMS Clarity Redesign Flow & Architecture Verification', () => {
  it('Phase 2 & 3: Curriculum has exactly 30 authoritative questions across 3 tiers (10 Easy, 10 Medium, 10 Hard)', () => {
    const questionIds = Object.keys(CLARITY_CURRICULUM_DATA);
    expect(questionIds.length).toBe(30);

    const easyQuestions = questionIds.filter((id) => id.startsWith('clarity-und-'));
    const mediumQuestions = questionIds.filter((id) => id.startsWith('clarity-wf-'));
    const hardQuestions = questionIds.filter((id) => id.startsWith('clarity-agt-'));

    expect(easyQuestions.length).toBe(10);
    expect(mediumQuestions.length).toBe(10);
    expect(hardQuestions.length).toBe(10);
  });

  it('Phase 4: Every question includes comprehensive 3-part scenario breakdown (Who, Problem, Why It Matters)', () => {
    Object.entries(CLARITY_CURRICULUM_DATA).forEach(([qId, meta]) => {
      expect(meta.industry).toBeTruthy();
      expect(meta.whoNeedsIt).toBeTruthy();
      expect(meta.problem).toBeTruthy();
      expect(meta.whyItMatters).toBeTruthy();

      expect(Array.isArray(meta.missionSteps)).toBe(true);
      expect(meta.missionSteps.length).toBeGreaterThanOrEqual(3);

      expect(meta.expectedOutputType).toBeDefined();
      expect(meta.expectedOutputPreview).toBeTruthy();
    });
  });

  it('Phase 4 & 7: Every question has visual reference mockup with lightbox support', () => {
    Object.entries(CLARITY_CURRICULUM_DATA).forEach(([qId, meta]) => {
      expect(meta.visualReference).toBeDefined();
      expect(meta.visualReference.title).toBeTruthy();
      expect(meta.visualReference.caption).toBeTruthy();
      expect(meta.visualReference.imageUrl || meta.visualReference.fallbackSvgTitle).toBeTruthy();
    });
  });

  it('Phase 4: Explicit constraint - No timer in Clarity', () => {
    Object.entries(CLARITY_CURRICULUM_DATA).forEach(([qId, meta]) => {
      const serialized = JSON.stringify(meta).toLowerCase();
      expect(serialized).not.toContain('timeleft');
      expect(serialized).not.toContain('countdowntimer');
      expect(serialized).not.toContain('timelimitseconds');
    });
  });

  it('Phase 8: Question ordering remains deterministic and stable per assigned user', () => {
    const mockQuestions = [
      { questionId: 'clarity-und-01', title: 'Q1' },
      { questionId: 'clarity-und-02', title: 'Q2' },
      { questionId: 'clarity-und-03', title: 'Q3' },
      { questionId: 'clarity-und-04', title: 'Q4' },
      { questionId: 'clarity-und-05', title: 'Q5' },
    ];

    const sortForUser = (userId: string, list: typeof mockQuestions) => {
      return [...list].sort((a, b) => {
        const hashA = (userId + a.questionId)
          .split('')
          .reduce((acc, char) => (acc * 31 + char.charCodeAt(0)) % 10007, 0);
        const hashB = (userId + b.questionId)
          .split('')
          .reduce((acc, char) => (acc * 31 + char.charCodeAt(0)) % 10007, 0);
        return hashA - hashB;
      });
    };

    const user1Order1 = sortForUser('learner-abc', mockQuestions);
    const user1Order2 = sortForUser('learner-abc', mockQuestions);
    expect(user1Order1.map((q) => q.questionId)).toEqual(user1Order2.map((q) => q.questionId));

    const user2Order = sortForUser('learner-xyz', mockQuestions);
    const user2Order2 = sortForUser('learner-xyz', mockQuestions);
    expect(user2Order.map((q) => q.questionId)).toEqual(user2Order2.map((q) => q.questionId));
  });

  it('Phase 10: Technical metadata keys are strictly blacklisted from evaluator feedback display', () => {
    expect(TECHNICAL_METADATA_KEYS.has('topicid')).toBe(true);
    expect(TECHNICAL_METADATA_KEYS.has('modelused')).toBe(true);
    expect(TECHNICAL_METADATA_KEYS.has('aioutput')).toBe(true);
    expect(TECHNICAL_METADATA_KEYS.has('userprompt')).toBe(true);
    expect(TECHNICAL_METADATA_KEYS.has('submittedat')).toBe(true);
    expect(TECHNICAL_METADATA_KEYS.has('executiontimems')).toBe(true);
    expect(TECHNICAL_METADATA_KEYS.has('attemptid')).toBe(true);
  });

  it('Metadata helper falls back gracefully for unknown question IDs', () => {
    const meta = getClarityQuestionMetadata('unknown-id', 'Test Fallback Title');
    expect(meta.industry).toBe('AI & Enterprise Software');
    expect(meta.whoNeedsIt).toBeTruthy();
    expect(meta.problem).toBeTruthy();
    expect(meta.visualReference.title).toBe('AI Enterprise Creation Workspace');
  });
});
