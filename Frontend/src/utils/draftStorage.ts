/**
 * Unsent work kept in this browser. Every key ends with the learner's id, so a shared computer
 * never shows one learner's draft to the next one.
 */
const OWNER_MARK = '__user_';
const DRAFT_KEY = /^aiims_(clarity_assignment|clarity|focus|prompt|assessment)_draft_/;

let owner = '';

const draftKeys = (): string[] => {
  try {
    return Object.keys(localStorage).filter((key) => DRAFT_KEY.test(key));
  } catch {
    return [];
  }
};

/** Called with the signed-in learner's id before any screen reads a draft. */
export const setDraftOwner = (userId?: string | null): void => {
  const next = userId || '';
  if (next === owner) return;
  owner = next;
  if (!owner) return;
  // Drafts saved before keys carried an owner could belong to anyone who used this browser
  draftKeys()
    .filter((key) => !key.includes(OWNER_MARK))
    .forEach((key) => removeDraft(key));
};

/** Adds the signed-in learner to a draft key such as `aiims_focus_draft_<questionId>`. */
export const draftKeyFor = (baseKey: string): string => `${baseKey}${OWNER_MARK}${owner || 'none'}`;

/** Whether the signed-in learner has a draft whose key starts with one of the prefixes. */
export const hasOwnDraft = (...prefixes: string[]): boolean =>
  draftKeys().some(
    (key) =>
      key.endsWith(`${OWNER_MARK}${owner || 'none'}`) &&
      prefixes.some((prefix) => key.startsWith(prefix))
  );

export const readDraft = (key: string): string => {
  try {
    return localStorage.getItem(key) || '';
  } catch {
    return '';
  }
};

/** Returns false when the browser refused to store the draft. */
export const writeDraft = (key: string, value: string): boolean => {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
};

export const removeDraft = (key: string): void => {
  try {
    localStorage.removeItem(key);
  } catch {
    // Storage is blocked, so there is nothing to remove
  }
};

/**
 * Unfinished assessment answers stay after sign-out so the learner can resume them. Their key
 * carries the learner's id, so the next person on this browser never sees them.
 */
const isKeptAtSignOut = (key: string): boolean =>
  key.startsWith('aiims_assessment_draft_') &&
  key.includes(OWNER_MARK) &&
  !key.endsWith(`${OWNER_MARK}none`);

/** Removes the drafts on this browser that should not outlive the session. Used at sign-out. */
export const clearAllDrafts = (): void =>
  draftKeys()
    .filter((key) => !isKeptAtSignOut(key))
    .forEach(removeDraft);
