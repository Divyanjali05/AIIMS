import { readFileSync } from 'fs';
import { describe, expect, it, vi } from 'vitest';
import { CLARITY_COURSE_CONTENT } from '../../data/clarityCourseContent';
import {
  CLARITY_IOT_QUESTIONS,
  CLARITY_SECURITY_QUESTIONS,
} from '../../data/clarityQuestionExpansion';
import { CLARITY_30_APPROVED_QUESTIONS } from '../../data/clarityQuestionBank';
import { FOCUS_45_APPROVED_QUESTIONS } from '../../data/focusQuestionBank';
import { FOCUS_EXPANSION_QUESTIONS } from '../../data/focusQuestionExpansion';
import { TOOL_DETAILS_BACKFILL } from '../../data/toolDetailsBackfill';
import { resolveDatasetPath } from '../../scripts/importMarketCandidates';
import { DEAD_TOOL_LINKS } from '../contentBackfill.service';

vi.mock('../../config/prisma', () => ({ prisma: {}, isDatabaseConnected: () => false }));

const LEVELS = ['Easy', 'Medium', 'Hard'];
const expansion = [
  ...FOCUS_EXPANSION_QUESTIONS,
  ...CLARITY_SECURITY_QUESTIONS,
  ...CLARITY_IOT_QUESTIONS,
];

describe('content backfill data', () => {
  it('brings every Focus domain to 10 questions at every difficulty', () => {
    const all = [...FOCUS_45_APPROVED_QUESTIONS, ...FOCUS_EXPANSION_QUESTIONS];
    for (const topic of ['Prompt Engineering', 'Evaluation & Auditing', 'Agentic Systems']) {
      for (const level of LEVELS) {
        const count = all.filter((q) => q.topic === topic && q.level === level).length;
        expect(count, `${topic} ${level}`).toBe(10);
      }
    }
  });

  it('gives each security and IoT level 10 questions', () => {
    for (const questions of [CLARITY_SECURITY_QUESTIONS, CLARITY_IOT_QUESTIONS]) {
      for (const level of LEVELS) {
        expect(questions.filter((q) => q.level === level)).toHaveLength(10);
      }
    }
  });

  it('has unique ids and titles, and module prefixes that pricing relies on', () => {
    const existing = [...FOCUS_45_APPROVED_QUESTIONS, ...CLARITY_30_APPROVED_QUESTIONS];
    const all = [...existing, ...expansion];
    expect(new Set(all.map((q) => q.questionId)).size).toBe(all.length);
    expect(new Set(all.map((q) => q.title)).size).toBe(all.length);
    expect(FOCUS_EXPANSION_QUESTIONS.every((q) => q.questionId.startsWith('focus-'))).toBe(true);
    expect(CLARITY_SECURITY_QUESTIONS.every((q) => q.questionId.startsWith('clarity-'))).toBe(true);
    expect(CLARITY_IOT_QUESTIONS.every((q) => q.questionId.startsWith('clarity-'))).toBe(true);
  });

  it('has complete questions whose rubrics add up to 100, marked as not reviewed', () => {
    for (const q of expansion) {
      for (const text of [q.title, q.promptText, q.hint, q.testScenario, ...q.expectedCriteria]) {
        expect(text.trim(), q.questionId).not.toBe('');
      }
      expect(q.scoringRubric.reduce((sum, r) => sum + r.maxScore, 0)).toBe(100);
      expect(q.source).toBe('AI');
      expect(q.reviewNotes).toMatch(/not yet reviewed/i);
    }
  });

  it('gives each course all four kinds of material, a valid quiz and an assignment', () => {
    expect(CLARITY_COURSE_CONTENT).toHaveLength(3);
    for (const course of CLARITY_COURSE_CONTENT) {
      expect(course.materials.map((m) => m.materialType).sort()).toEqual([
        'DOCUMENT',
        'HARDWARE_SPEC',
        'PPT',
        'VIDEO',
      ]);
      for (const m of course.materials) {
        expect(Boolean(m.contentBody) || /^https:\/\//.test(m.externalUrl ?? '')).toBe(true);
        expect((m.contentBody ?? '').length).toBeLessThan(25_000);
      }
      for (const q of course.quiz.questions) {
        expect(q.options[q.answer]).toBeTruthy();
        expect(new Set(q.options).size).toBe(4);
      }
      expect(course.assignment.instructions).not.toBe('');
    }
  });

  it('describes every listed tool in all four fields', () => {
    for (const [id, tool] of Object.entries(TOOL_DETAILS_BACKFILL)) {
      for (const list of Object.values(tool)) expect(list.length, id).toBeGreaterThan(0);
    }
  });

  it('replaces dead tool links with working https pages, also in the import data', () => {
    const candidates = readFileSync(
      resolveDatasetPath('AIIMS_MARKET_TOOLS_CANDIDATES.json'),
      'utf8'
    );
    for (const [id, links] of Object.entries(DEAD_TOOL_LINKS)) {
      expect(candidates, id).toContain(`"${id}"`);
      for (const { from, to } of links) {
        expect(to).toMatch(/^https:\/\//);
        expect(to).not.toBe(from);
        expect(candidates, from).not.toContain(`"${from}"`);
      }
    }
  });
});
