import { hasOwnDraft } from './draftStorage';

export type AssessmentProgressLabel = 'Completed' | 'In Progress' | 'Not Started';

/**
 * One status for the baseline assessment on every page (Home, Profile, Journey). Answers saved
 * to the account or on this device mean it has started, even before the status field says so.
 */
export function getAssessmentProgressLabel(assessment?: {
  status?: string;
  answers?: Record<string | number, unknown> | null;
}): AssessmentProgressLabel {
  if (assessment?.status === 'completed') return 'Completed';
  const hasAnswers = Object.keys(assessment?.answers || {}).length > 0;
  if (assessment?.status === 'in_progress' || hasAnswers) return 'In Progress';
  return hasOwnDraft('aiims_assessment_draft_') ? 'In Progress' : 'Not Started';
}

/** Buttons say "Resume Assessment" once answers exist, never "Start" on an assessment in progress */
export function getAssessmentActionLabel(
  assessment: Parameters<typeof getAssessmentProgressLabel>[0],
  startLabel: string
): string {
  return getAssessmentProgressLabel(assessment) === 'In Progress'
    ? 'Resume Assessment'
    : startLabel;
}
