/**
 * Shared client-side form validation helpers for AIIMS auth flows.
 * Server-side validation (Backend/src/schemas/auth.schema.ts) remains the source of truth;
 * these helpers only provide immediate inline feedback.
 */

export const FULL_NAME_MIN_LENGTH = 2;
export const FULL_NAME_MAX_LENGTH = 100;
export const EMAIL_MAX_LENGTH = 254;

// Pragmatic email shape check: local@domain.tld, no whitespace, single @.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Letters (any script), combining marks, spaces, apostrophes, hyphens and periods.
const FULL_NAME_PATTERN = /^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u;

export const isValidEmail = (value: string): boolean => {
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= EMAIL_MAX_LENGTH && EMAIL_PATTERN.test(trimmed);
};

export const getEmailError = (value: string): string | null => {
  if (!value.trim()) return 'Email address is required.';
  if (!isValidEmail(value)) return 'Please enter a valid email address (e.g. name@example.com).';
  return null;
};

export const getFullNameError = (value: string): string | null => {
  const trimmed = value.trim();
  if (!trimmed) return 'Full name is required.';
  if (trimmed.length < FULL_NAME_MIN_LENGTH)
    return `Full name must be at least ${FULL_NAME_MIN_LENGTH} characters.`;
  if (trimmed.length > FULL_NAME_MAX_LENGTH)
    return `Full name must be ${FULL_NAME_MAX_LENGTH} characters or fewer.`;
  if (!FULL_NAME_PATTERN.test(trimmed))
    return 'Full name can only contain letters, spaces, hyphens, apostrophes and periods.';
  return null;
};

/**
 * Validates a post-login redirect target taken from a `?next=` query parameter.
 * Only same-origin absolute paths are accepted (blocks `//evil.com`, `https://…`, `/\evil`).
 */
export const getSafeRedirectPath = (raw: string | null | undefined): string | null => {
  if (!raw) return null;
  const value = raw.trim();
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return null;
  if (/[\s\u0000-\u001f]/.test(value)) return null;
  if (value.length > 512) return null;
  return value;
};
