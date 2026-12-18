import { z } from 'zod';

const CONTROL_CHARS_REGEX = /[\u0000-\u001F\u007F]/;
const ALLOWED_INTERNAL_MATERIAL_OR_ATTACHMENT_PREFIXES = [
  '/api/clarity/materials/',
  '/api/focus/attachments/',
];

export interface UrlValidationResult {
  valid: boolean;
  normalized?: string;
  error?: string;
}

/**
 * Validates that a URL uses strictly `http:` or `https:` with a valid hostname
 * and contains no embedded userinfo credentials or control characters.
 */
export function validateSafeHttpUrl(
  rawUrl: string,
  fieldLabel: string = 'URL'
): UrlValidationResult {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || CONTROL_CHARS_REGEX.test(trimmed)) {
    return { valid: false, error: `${fieldLabel} must be a valid http:// or https:// URL.` };
  }

  try {
    const parsed = new URL(trimmed);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return {
        valid: false,
        error: `${fieldLabel} must use only safe http:// or https:// schemes.`,
      };
    }
    if (!parsed.hostname || parsed.username || parsed.password) {
      return { valid: false, error: `${fieldLabel} must contain a valid hostname.` };
    }
    return { valid: true, normalized: parsed.toString() };
  } catch {
    return { valid: false, error: `${fieldLabel} must be a valid complete URL.` };
  }
}

/**
 * Validates material file URLs and submission attachment URLs.
 * Allows either a safe `http:`/`https:` URL or a strictly whitelisted internal
 * `/api/clarity/materials/...` or `/api/focus/attachments/...` path.
 */
export function validateSafeAttachmentOrHttpUrl(
  rawUrl: string,
  fieldLabel: string = 'Attachment URL'
): UrlValidationResult {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || CONTROL_CHARS_REGEX.test(trimmed)) {
    return { valid: false, error: `${fieldLabel} is invalid.` };
  }

  if (
    trimmed.startsWith('/') &&
    !trimmed.startsWith('//') &&
    !trimmed.includes('\\') &&
    !trimmed.includes('..') &&
    !/\s/.test(trimmed) &&
    ALLOWED_INTERNAL_MATERIAL_OR_ATTACHMENT_PREFIXES.some((prefix) => trimmed.startsWith(prefix))
  ) {
    return { valid: true, normalized: trimmed };
  }

  return validateSafeHttpUrl(trimmed, fieldLabel);
}

export function createRequiredSafeHttpUrlSchema(fieldLabel: string = 'URL', maxLen: number = 1000) {
  return z
    .string()
    .trim()
    .min(1, `${fieldLabel} is required`)
    .max(maxLen)
    .refine((val) => validateSafeHttpUrl(val, fieldLabel).valid, {
      message: `${fieldLabel} must be a valid http:// or https:// URL.`,
    });
}

export function createOptionalSafeHttpUrlSchema(fieldLabel: string = 'URL', maxLen: number = 1000) {
  return z
    .string()
    .trim()
    .max(maxLen)
    .optional()
    .nullable()
    .refine(
      (val) => {
        if (!val) return true;
        return validateSafeHttpUrl(val, fieldLabel).valid;
      },
      { message: `${fieldLabel} must be a valid http:// or https:// URL.` }
    );
}

export function createOptionalSafeAttachmentUrlSchema(
  fieldLabel: string = 'Attachment URL',
  maxLen: number = 1000
) {
  return z
    .string()
    .trim()
    .max(maxLen)
    .optional()
    .nullable()
    .refine(
      (val) => {
        if (!val) return true;
        return validateSafeAttachmentOrHttpUrl(val, fieldLabel).valid;
      },
      {
        message: `${fieldLabel} must be a valid http://, https://, or internal AIIMS resource URL.`,
      }
    );
}
