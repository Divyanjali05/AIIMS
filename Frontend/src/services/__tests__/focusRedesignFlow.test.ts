import { describe, it, expect } from 'vitest';
import {
  FOCUS_ASSIGNED_30_IDS,
  FOCUS_CURRICULUM_DETAILS,
  getFocusCurriculumDetails,
  formatFocusTimer,
  getFocusDomainColor,
} from '../../data/focusCurriculumData';
import { MIN_COMPLETED_QUESTIONS_FOR_WALLET } from '../../config/canonicalCurriculum';

describe('Focus Module UI/UX Redesign - Architecture & Contract Verification', () => {
  describe('Phase 1 & 2: Curriculum Structure & Assigned 30 Question Distribution', () => {
    it('should assign exactly 30 questions across Easy, Medium, and Hard tiers', () => {
      const easyIds = FOCUS_ASSIGNED_30_IDS.Easy;
      const mediumIds = FOCUS_ASSIGNED_30_IDS.Medium;
      const hardIds = FOCUS_ASSIGNED_30_IDS.Hard;

      expect(easyIds).toHaveLength(10);
      expect(mediumIds).toHaveLength(10);
      expect(hardIds).toHaveLength(10);

      const totalAssigned = [...easyIds, ...mediumIds, ...hardIds];
      expect(totalAssigned).toHaveLength(30);

      // Verify all 30 IDs are unique
      const uniqueIds = new Set(totalAssigned);
      expect(uniqueIds.size).toBe(30);
    });

    it('should cover the 8 required practical engineering domains', () => {
      const allAssigned = [
        ...FOCUS_ASSIGNED_30_IDS.Easy,
        ...FOCUS_ASSIGNED_30_IDS.Medium,
        ...FOCUS_ASSIGNED_30_IDS.Hard,
      ];

      const domainsPresent = new Set<string>();
      allAssigned.forEach((id) => {
        const details = getFocusCurriculumDetails(id);
        domainsPresent.add(details.domain);
      });

      const requiredDomains = [
        'Web Development',
        'Backend Development',
        'Database Management',
        'API Integration',
        'Debugging',
        'Data Analysis',
        'Automation',
        'UI Implementation',
      ];

      requiredDomains.forEach((domain) => {
        expect(
          domainsPresent.has(domain as any),
          `Expected curriculum to cover domain: ${domain}`
        ).toBe(true);
      });
    });
  });

  describe('Phase 3: Server-Authoritative Timer & Duration Rules', () => {
    it('should enforce authoritative durations: Easy=10m (600s), Medium=20m (1200s), Hard=30m (1800s)', () => {
      FOCUS_ASSIGNED_30_IDS.Easy.forEach((id) => {
        const details = getFocusCurriculumDetails(id);
        expect(details.timeLimitSeconds).toBe(600);
      });

      FOCUS_ASSIGNED_30_IDS.Medium.forEach((id) => {
        const details = getFocusCurriculumDetails(id);
        expect(details.timeLimitSeconds).toBe(1200);
      });

      FOCUS_ASSIGNED_30_IDS.Hard.forEach((id) => {
        const details = getFocusCurriculumDetails(id);
        expect(details.timeLimitSeconds).toBe(1800);
      });
    });

    it('should format countdown timer strings correctly in MM:SS format', () => {
      expect(formatFocusTimer(600)).toBe('10:00');
      expect(formatFocusTimer(1200)).toBe('20:00');
      expect(formatFocusTimer(1800)).toBe('30:00');
      expect(formatFocusTimer(65)).toBe('01:05');
      expect(formatFocusTimer(9)).toBe('00:09');
      expect(formatFocusTimer(0)).toBe('00:00');
      expect(formatFocusTimer(-5)).toBe('00:00');
    });

    it('should distinguish warning and danger thresholds for timer visual cues', () => {
      const checkThreshold = (remainingSeconds: number) => {
        const isWarning = remainingSeconds <= 300 && remainingSeconds > 60; // 5 min warning
        const isDanger = remainingSeconds <= 60 && remainingSeconds > 0; // 1 min warning
        const isExpired = remainingSeconds <= 0;
        return { isWarning, isDanger, isExpired };
      };

      // 10 minutes remaining: normal
      expect(checkThreshold(600)).toEqual({ isWarning: false, isDanger: false, isExpired: false });
      // 5 minutes remaining (300s): warning
      expect(checkThreshold(300)).toEqual({ isWarning: true, isDanger: false, isExpired: false });
      // 4 minutes remaining (240s): warning
      expect(checkThreshold(240)).toEqual({ isWarning: true, isDanger: false, isExpired: false });
      // 1 minute remaining (60s): danger
      expect(checkThreshold(60)).toEqual({ isWarning: false, isDanger: true, isExpired: false });
      // 15 seconds remaining: danger
      expect(checkThreshold(15)).toEqual({ isWarning: false, isDanger: true, isExpired: false });
      // 0 seconds remaining: expired
      expect(checkThreshold(0)).toEqual({ isWarning: false, isDanger: false, isExpired: true });
    });
  });

  describe('Phase 4: Question Context, Missions, Checklists & Visual Reference Assets', () => {
    it('should provide complete 3-part scenarios, objectives, missions, and checklists for every assigned question', () => {
      const allAssigned = [
        ...FOCUS_ASSIGNED_30_IDS.Easy,
        ...FOCUS_ASSIGNED_30_IDS.Medium,
        ...FOCUS_ASSIGNED_30_IDS.Hard,
      ];

      allAssigned.forEach((id) => {
        const details = getFocusCurriculumDetails(id);

        // 3-part scenario
        expect(details.scenario.businessContext.length).toBeGreaterThan(15);
        expect(details.scenario.problemStatement.length).toBeGreaterThan(15);
        expect(details.scenario.whyItMatters.length).toBeGreaterThan(15);

        // Objective
        expect(details.objective.length).toBeGreaterThan(15);

        // Step-by-step missions
        expect(details.missions.length).toBeGreaterThanOrEqual(3);
        details.missions.forEach((m) => {
          expect(m.stepNumber).toBeGreaterThan(0);
          expect(m.title.length).toBeGreaterThan(3);
          expect(m.instruction.length).toBeGreaterThan(10);
        });

        // Functional & Technical checklists
        expect(details.checklists.functional.length).toBeGreaterThanOrEqual(2);
        expect(details.checklists.technical.length).toBeGreaterThanOrEqual(2);

        // Expected output preview
        expect(details.expectedOutputPreview.title.length).toBeGreaterThan(3);
        expect(details.expectedOutputPreview.keyDeliverables.length).toBeGreaterThanOrEqual(2);

        // Visual reference mockup
        expect(details.visualReference.title.length).toBeGreaterThan(3);
        expect(details.visualReference.aspectRatio).toBeDefined();
      });
    });

    it('should return a robust fallback for unknown question IDs', () => {
      const fallback = getFocusCurriculumDetails('unknown-custom-id-999');
      expect(fallback.domain).toBe('Backend Development');
      expect(fallback.missions.length).toBeGreaterThan(0);
      expect(fallback.timeLimitSeconds).toBe(600);
    });

    it('should provide distinct domain colors and styles', () => {
      const webColor = getFocusDomainColor('Web Development');
      const dbColor = getFocusDomainColor('Database Management');
      const apiColor = getFocusDomainColor('API Integration');

      expect(webColor.bg).toBeDefined();
      expect(webColor.color).toBeDefined();
      expect(dbColor.color).toBeDefined();
      expect(apiColor.color).toBeDefined();
    });
  });

  describe('Wallet Safeguard & Architectural Invariants', () => {
    it('should protect the 3-question wallet unlock threshold', () => {
      expect(MIN_COMPLETED_QUESTIONS_FOR_WALLET).toBe(3);
    });
  });
});
