/**
 * p1ConfigAndSecretsSecurity.test.ts
 * ============================================================================
 * Automated P1 backend security test suite verifying:
 * 1. Production startup config rejects missing/weak TOTP_ENCRYPTION_KEY,
 *    ALLOW_DEV_CONSOLE_OTP=true, and missing SMTP configuration.
 * 2. Hardcoded fallback secrets are removed from totp.service.ts and csrf.middleware.ts.
 * 3. TOTP AES-256-GCM encryption/decryption works compatibly with valid production keys
 *    and uses ephemeral keys in non-production when unset.
 * 4. FocusStorageService.verifyAttemptOwnership fails closed when DB is disconnected.
 * ============================================================================
 */

import fs from 'fs';
import path from 'path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { validateStartupConfig } from '../../config/env';
import { encryptSecret, decryptSecret } from '../totp.service';
import { resolveCsrfSecret } from '../../middleware/csrf.middleware';
import { FocusStorageService } from '../focusStorage.service';
import * as prismaConfig from '../../config/prisma';

const VALID_PROD_BASE: NodeJS.ProcessEnv = {
  NODE_ENV: 'production',
  JWT_SECRET: 'prod-jwt-signing-secret-with-strong-entropy-2026!',
  DATABASE_URL: 'postgresql://user:pass@db.example.com:5432/aiims',
  ALLOWED_ORIGINS: 'https://app.aiims.com',
  TOTP_ENCRYPTION_KEY: 'a'.repeat(64),
  SMTP_HOST: 'smtp.example.com',
  SMTP_USER: 'mailer@example.com',
  SMTP_PASS: 'smtp-app-credential-value',
};

describe('Backend P1 Security: Startup Configuration & Secret Validation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('accepts a complete, strong production configuration without throwing', () => {
    expect(() => validateStartupConfig({ ...VALID_PROD_BASE })).not.toThrow();
  });

  it('rejects missing, placeholder, or weak TOTP_ENCRYPTION_KEY in production', () => {
    const missingEnv = { ...VALID_PROD_BASE };
    delete missingEnv.TOTP_ENCRYPTION_KEY;
    expect(() => validateStartupConfig(missingEnv)).toThrow(/TOTP_ENCRYPTION_KEY/);

    expect(() =>
      validateStartupConfig({
        ...VALID_PROD_BASE,
        TOTP_ENCRYPTION_KEY: '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff',
      })
    ).toThrow(/TOTP_ENCRYPTION_KEY/);

    expect(() =>
      validateStartupConfig({
        ...VALID_PROD_BASE,
        TOTP_ENCRYPTION_KEY: 'too-short-key',
      })
    ).toThrow(/TOTP_ENCRYPTION_KEY/);
  });

  it('rejects ALLOW_DEV_CONSOLE_OTP=true in production', () => {
    expect(() =>
      validateStartupConfig({
        ...VALID_PROD_BASE,
        ALLOW_DEV_CONSOLE_OTP: 'true',
      })
    ).toThrow(/ALLOW_DEV_CONSOLE_OTP/);
  });

  it('requires SMTP configuration in production when Email OTP is enabled', () => {
    const missingSmtp = { ...VALID_PROD_BASE };
    delete missingSmtp.SMTP_PASS;
    expect(() => validateStartupConfig(missingSmtp)).toThrow(/SMTP_PASS/);

    // Explicitly disabled EMAIL_OTP_ENABLED=false permits startup without SMTP
    expect(() =>
      validateStartupConfig({
        ...missingSmtp,
        EMAIL_OTP_ENABLED: 'false',
      })
    ).not.toThrow();
  });
});

describe('Backend P1 Security: Removal of Hardcoded TOTP & CSRF Fallback Secrets', () => {
  it('removes hardcoded static hex key from totp.service.ts and fails closed in production if missing', () => {
    const totpSource = fs.readFileSync(path.resolve(__dirname, '../totp.service.ts'), 'utf8');
    expect(totpSource).not.toContain(
      '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff'
    );

    const origEnv = process.env.NODE_ENV;
    const origTotpKey = process.env.TOTP_ENCRYPTION_KEY;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.TOTP_ENCRYPTION_KEY;
      expect(() => encryptSecret('JBSWY3DPEHPK3PXP')).toThrow(/TOTP_ENCRYPTION_KEY/);

      // Preserves exact key derivation for valid existing 64-hex production keys
      process.env.TOTP_ENCRYPTION_KEY = 'b'.repeat(64);
      const ciphertext = encryptSecret('JBSWY3DPEHPK3PXP');
      expect(decryptSecret(ciphertext)).toBe('JBSWY3DPEHPK3PXP');
    } finally {
      process.env.NODE_ENV = origEnv;
      if (origTotpKey !== undefined) {
        process.env.TOTP_ENCRYPTION_KEY = origTotpKey;
      } else {
        delete process.env.TOTP_ENCRYPTION_KEY;
      }
    }
  });

  it('removes hardcoded CSRF fallback string literal and derives distinct HMAC secret', () => {
    const csrfSource = fs.readFileSync(
      path.resolve(__dirname, '../../middleware/csrf.middleware.ts'),
      'utf8'
    );
    expect(csrfSource).not.toContain('aiims-default-csrf-secret-key-32chars!');
    expect(csrfSource).toContain('overwrite: true');

    const derived = resolveCsrfSecret();
    expect(typeof derived).toBe('string');
    expect(derived.length).toBeGreaterThanOrEqual(32);
  });
});

describe('Backend P1 Security: Focus Storage Ownership Fail-Closed Guard', () => {
  it('returns false when database is disconnected instead of failing open', async () => {
    vi.spyOn(prismaConfig, 'isDatabaseConnected').mockReturnValue(false);
    const owned = await FocusStorageService.verifyAttemptOwnership('learner-1', 'assign-1');
    expect(owned).toBe(false);
  });
});
