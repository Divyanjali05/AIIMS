import { describe, it, expect } from 'vitest';
import {
  isValidEmail,
  getEmailError,
  getFullNameError,
  getSafeRedirectPath,
  FULL_NAME_MAX_LENGTH,
} from '../formValidation';

describe('QA BUG-003: registration email validation', () => {
  it('rejects malformed emails', () => {
    for (const bad of [
      'abc@',
      'abc',
      '@example.com',
      'a b@example.com',
      'abc@example',
      'a@@b.com',
    ]) {
      expect(isValidEmail(bad)).toBe(false);
      expect(getEmailError(bad)).not.toBeNull();
    }
  });

  it('accepts well-formed emails', () => {
    for (const good of ['name@example.com', 'first.last+tag@sub.example.co.in', '  a@b.io  ']) {
      expect(isValidEmail(good)).toBe(true);
      expect(getEmailError(good)).toBeNull();
    }
  });

  it('reports a required error for empty input', () => {
    expect(getEmailError('   ')).toBe('Email address is required.');
  });
});

describe('QA BUG-004: full name validation', () => {
  it('rejects markup, digits and symbols', () => {
    expect(getFullNameError('<script>alert(1)</script> 12345 @@@')).not.toBeNull();
    expect(getFullNameError('Alex 123')).not.toBeNull();
    expect(getFullNameError('Alex@Johnson')).not.toBeNull();
  });

  it('enforces length limits', () => {
    expect(getFullNameError('A')).not.toBeNull();
    expect(getFullNameError('A'.repeat(FULL_NAME_MAX_LENGTH + 1))).not.toBeNull();
    expect(getFullNameError('')).toBe('Full name is required.');
  });

  it('accepts real-world names', () => {
    for (const name of [
      'Alex Johnson',
      "Mary-Jane O'Neil",
      'Dr. Ravi K.',
      'José Álvarez',
      'దివ్య',
    ]) {
      expect(getFullNameError(name)).toBeNull();
    }
  });
});

describe('QA BUG-007: safe post-login redirect path', () => {
  it('accepts same-origin paths', () => {
    expect(getSafeRedirectPath('/profile')).toBe('/profile');
    expect(getSafeRedirectPath('/staff/review/abc123')).toBe('/staff/review/abc123');
  });

  it('rejects open-redirect attempts', () => {
    for (const bad of [
      '//evil.com',
      'https://evil.com',
      '/\\evil.com',
      'profile',
      '',
      null,
      '/a b',
    ]) {
      expect(getSafeRedirectPath(bad)).toBeNull();
    }
  });
});
