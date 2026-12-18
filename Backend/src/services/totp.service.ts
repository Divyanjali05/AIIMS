/**
 * totp.service.ts
 * ---------------------------------
 * TOTP (Time-based One-Time Password) helpers for AIIMS staff 2FA.
 *
 * Security characteristics:
 *  - Secrets are AES-256-GCM encrypted at rest with a key from TOTP_ENCRYPTION_KEY env var.
 *  - Backup codes are stored as SHA-256 hashes; each code is single-use.
 *  - TOTP verification window: ±1 step (30-second tolerance for slight clock drift).
 */

import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import * as otplib from 'otplib';
import QRCode from 'qrcode';
import { config, isValidProductionTotpKey } from '../config/env';

// ── Encryption constants ──────────────────────────────────────────────────────

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // 96-bit IV for GCM
const AUTH_TAG_LENGTH = 16;

let devEphemeralTotpKey: Buffer | null = null;

function getEncryptionKey(): Buffer {
  const raw = process.env.TOTP_ENCRYPTION_KEY?.trim();
  const isProd = process.env.NODE_ENV === 'production';

  if (!raw) {
    if (isProd) {
      throw new Error('FATAL: TOTP_ENCRYPTION_KEY environment variable is not set in production.');
    }
    if (!devEphemeralTotpKey) {
      console.warn(
        '⚠️  [SECURITY WARNING] TOTP_ENCRYPTION_KEY not set; using process-local ephemeral key for non-production.'
      );
      devEphemeralTotpKey = crypto.randomBytes(32);
    }
    return devEphemeralTotpKey;
  }

  if (isProd && !isValidProductionTotpKey(raw)) {
    throw new Error(
      'FATAL: Invalid or weak TOTP_ENCRYPTION_KEY configured in production environment.'
    );
  }

  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }
  return crypto.createHash('sha256').update(raw).digest();
}

// ── Encrypt / decrypt helpers ─────────────────────────────────────────────────

/**
 * Encrypts a plain-text string and returns a colon-delimited string:
 *   <hex-iv>:<hex-authTag>:<hex-ciphertext>
 */
export function encryptSecret(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

/**
 * Decrypts a value previously produced by encryptSecret().
 * Throws if the ciphertext has been tampered with.
 */
export function decryptSecret(encoded: string): string {
  const parts = encoded.split(':');
  if (parts.length !== 3) throw new Error('Invalid encrypted secret format.');
  const [ivHex, authTagHex, ciphertextHex] = parts;
  const key = getEncryptionKey();
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');
  const ciphertext = Buffer.from(ciphertextHex, 'hex');
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

// ── TOTP helpers ──────────────────────────────────────────────────────────────

/** Generate a new TOTP secret (base32). */
export function generateTotpSecret(): string {
  return otplib.generateSecret();
}

/** Generate the otpauth:// URI consumed by authenticator apps. */
export function generateOtpauthUri(secret: string, userEmail: string): string {
  return otplib.generateURI({
    secret,
    label: userEmail,
    issuer: 'AIIMS Staff',
  });
}

/** Render a PNG data-URL QR code for the otpauth URI. */
export async function generateQrCodeDataUrl(otpauthUri: string): Promise<string> {
  return QRCode.toDataURL(otpauthUri, { errorCorrectionLevel: 'M', margin: 2, width: 256 });
}

/**
 * Verify a TOTP code against a plain-text secret.
 * Returns true if valid (window ±1 step).
 */
export async function verifyTotpCode(token: string, secret: string): Promise<boolean> {
  try {
    const normalised = token.replace(/\s/g, '');
    // otplib v12 default window is ±1
    const result = await otplib.verify({ token: normalised, secret });
    return result.valid === true;
  } catch {
    return false;
  }
}

/**
 * Generate a TOTP code for a secret (used in tests).
 */
export async function generateTotpCode(secret: string): Promise<string> {
  return otplib.generate({ secret });
}

// ── Backup codes ──────────────────────────────────────────────────────────────

const BACKUP_CODE_COUNT = 8;

/** Generate plain-text backup codes (shown once to the user). */
export function generateBackupCodes(): string[] {
  const codes: string[] = [];
  for (let i = 0; i < BACKUP_CODE_COUNT; i++) {
    const raw = crypto.randomBytes(4).toString('hex').toUpperCase();
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4)}`);
  }
  return codes;
}

/** Hash a backup code for storage (SHA-256, hex). */
export function hashBackupCode(code: string): string {
  return crypto.createHash('sha256').update(code.replace(/-/g, '').toUpperCase()).digest('hex');
}

/**
 * Check whether a raw backup code matches any stored hash.
 * Returns the index of the matching hash (for deletion), or -1 if no match.
 */
export function findMatchingBackupCodeIndex(rawCode: string, storedHashes: string[]): number {
  const candidate = hashBackupCode(rawCode);
  return storedHashes.findIndex((h) => h === candidate);
}

// ── TOTP Login Challenge Tokens ──────────────────────────────────────────────

export const TOTP_LOGIN_CHALLENGE_PURPOSE = 'totp_login' as const;
export const TOTP_LOGIN_CHALLENGE_TTL_SECONDS = 300; // 5 minutes

export interface TotpLoginChallengePayload {
  sub: string;
  userId: string;
  purpose: typeof TOTP_LOGIN_CHALLENGE_PURPOSE;
  jti: string;
  iat?: number;
  exp?: number;
}

export type VerifyTotpChallengeResult =
  | { valid: true; payload: TotpLoginChallengePayload }
  | { valid: false; code: 'INVALID_TOTP_CHALLENGE' | 'TOTP_CHALLENGE_EXPIRED'; error: string };

const consumedTotpLoginChallenges = new Map<string, number>();

function pruneExpiredConsumedChallenges(nowMs: number = Date.now()): void {
  for (const [jti, expiresAtMs] of consumedTotpLoginChallenges.entries()) {
    if (expiresAtMs <= nowMs) {
      consumedTotpLoginChallenges.delete(jti);
    }
  }
}

function getTotpLoginChallengeSecret(): string {
  const baseSecret = config.jwtSecret?.trim();
  if (!baseSecret) {
    throw new Error('FATAL: Missing cryptographic secret for TOTP login challenges.');
  }
  return crypto
    .createHmac('sha256', baseSecret)
    .update('aiims-totp-login-challenge-v1')
    .digest('hex');
}

/**
 * Issues a short-lived, cryptographically signed Step-1 login challenge token
 * bound to a specific userId and purpose `'totp_login'`.
 */
export function issueTotpLoginChallenge(userId: string): {
  token: string;
  challengeId: string;
  expiresInSeconds: number;
} {
  const challengeId = crypto.randomUUID();
  const token = jwt.sign(
    {
      sub: userId,
      userId,
      purpose: TOTP_LOGIN_CHALLENGE_PURPOSE,
      jti: challengeId,
    },
    getTotpLoginChallengeSecret(),
    {
      algorithm: 'HS256',
      expiresIn: TOTP_LOGIN_CHALLENGE_TTL_SECONDS,
    }
  );
  return {
    token,
    challengeId,
    expiresInSeconds: TOTP_LOGIN_CHALLENGE_TTL_SECONDS,
  };
}

/**
 * Verifies a Step-1 TOTP login challenge token (signature, expiration, purpose, user binding, jti).
 */
export function verifyTotpLoginChallengeToken(token: string): VerifyTotpChallengeResult {
  const trimmed = typeof token === 'string' ? token.trim() : '';
  if (!trimmed) {
    return {
      valid: false,
      code: 'INVALID_TOTP_CHALLENGE',
      error: 'Invalid or missing 2FA login challenge. Please sign in again.',
    };
  }

  try {
    const decoded = jwt.verify(trimmed, getTotpLoginChallengeSecret(), {
      algorithms: ['HS256'],
    }) as Partial<TotpLoginChallengePayload>;

    if (
      !decoded ||
      decoded.purpose !== TOTP_LOGIN_CHALLENGE_PURPOSE ||
      typeof decoded.userId !== 'string' ||
      !decoded.userId.trim() ||
      decoded.sub !== decoded.userId ||
      typeof decoded.jti !== 'string' ||
      !decoded.jti.trim()
    ) {
      return {
        valid: false,
        code: 'INVALID_TOTP_CHALLENGE',
        error: 'Invalid 2FA login challenge. Please sign in again.',
      };
    }

    return {
      valid: true,
      payload: decoded as TotpLoginChallengePayload,
    };
  } catch (err: unknown) {
    if (err instanceof jwt.TokenExpiredError) {
      return {
        valid: false,
        code: 'TOTP_CHALLENGE_EXPIRED',
        error: '2FA verification session has expired. Please sign in again.',
      };
    }
    return {
      valid: false,
      code: 'INVALID_TOTP_CHALLENGE',
      error: 'Invalid 2FA login challenge. Please sign in again.',
    };
  }
}

export function isTotpLoginChallengeConsumedInMemory(jti: string): boolean {
  pruneExpiredConsumedChallenges();
  return consumedTotpLoginChallenges.has(jti);
}

export function markTotpLoginChallengeConsumedInMemory(jti: string, expSeconds?: number): void {
  const nowMs = Date.now();
  pruneExpiredConsumedChallenges(nowMs);
  const expiresAtMs =
    typeof expSeconds === 'number' && Number.isFinite(expSeconds)
      ? Math.max(nowMs + 60_000, expSeconds * 1000)
      : nowMs + TOTP_LOGIN_CHALLENGE_TTL_SECONDS * 1000;
  consumedTotpLoginChallenges.set(jti, expiresAtMs);
}

export function clearConsumedTotpLoginChallenges(): void {
  consumedTotpLoginChallenges.clear();
}

// ── Password-Change Challenge Tokens ─────────────────────────────────────────

export const PASSWORD_CHANGE_CHALLENGE_PURPOSE = 'password_change_required' as const;
export const PASSWORD_CHANGE_CHALLENGE_TTL_SECONDS = 300; // 5 minutes

export interface PasswordChangeChallengePayload {
  sub: string;
  userId: string;
  email: string;
  purpose: typeof PASSWORD_CHANGE_CHALLENGE_PURPOSE;
  totpVerified: boolean;
  jti: string;
  iat?: number;
  exp?: number;
}

export type VerifyPasswordChangeChallengeResult =
  | { valid: true; payload: PasswordChangeChallengePayload }
  | {
      valid: false;
      code:
        | 'AUTHENTICATION_REQUIRED'
        | 'INVALID_PASSWORD_CHANGE_CHALLENGE'
        | 'PASSWORD_CHANGE_CHALLENGE_EXPIRED';
      error: string;
    };

function getPasswordChangeChallengeSecret(): string {
  const baseSecret = config.jwtSecret?.trim();
  if (!baseSecret) {
    throw new Error('FATAL: Missing cryptographic secret for password-change challenges.');
  }
  return crypto
    .createHmac('sha256', baseSecret)
    .update('aiims-password-change-challenge-v1')
    .digest('hex');
}

/**
 * Issues a short-lived, cryptographically signed single-use challenge token
 * bound to a verified account (after password and any required TOTP factor)
 * for completing forced (`mustChangePassword`) updates.
 */
export function issuePasswordChangeChallenge(
  userId: string,
  email: string,
  options: { totpVerified: boolean }
): {
  token: string;
  challengeId: string;
  expiresInSeconds: number;
} {
  const challengeId = crypto.randomUUID();
  const normalizedEmail = email.toLowerCase().trim();
  const token = jwt.sign(
    {
      sub: userId,
      userId,
      email: normalizedEmail,
      purpose: PASSWORD_CHANGE_CHALLENGE_PURPOSE,
      totpVerified: Boolean(options.totpVerified),
      jti: challengeId,
    },
    getPasswordChangeChallengeSecret(),
    {
      algorithm: 'HS256',
      expiresIn: PASSWORD_CHANGE_CHALLENGE_TTL_SECONDS,
    }
  );
  return {
    token,
    challengeId,
    expiresInSeconds: PASSWORD_CHANGE_CHALLENGE_TTL_SECONDS,
  };
}

/**
 * Verifies a password-change challenge token (signature, expiry, purpose, account binding, jti).
 * Replay consumption is enforced transactionally in PostgreSQL (`audit_logs` + `FOR UPDATE`).
 */
export function verifyPasswordChangeChallengeToken(
  token: unknown
): VerifyPasswordChangeChallengeResult {
  const trimmed = typeof token === 'string' ? token.trim() : '';
  if (!trimmed) {
    return {
      valid: false,
      code: 'AUTHENTICATION_REQUIRED',
      error:
        'Authentication or a verified password-change challenge is required. Please sign in again.',
    };
  }

  try {
    const decoded = jwt.verify(trimmed, getPasswordChangeChallengeSecret(), {
      algorithms: ['HS256'],
    }) as Partial<PasswordChangeChallengePayload>;

    if (
      !decoded ||
      decoded.purpose !== PASSWORD_CHANGE_CHALLENGE_PURPOSE ||
      typeof decoded.userId !== 'string' ||
      !decoded.userId.trim() ||
      decoded.sub !== decoded.userId ||
      typeof decoded.email !== 'string' ||
      !decoded.email.trim() ||
      typeof decoded.jti !== 'string' ||
      !decoded.jti.trim() ||
      typeof decoded.totpVerified !== 'boolean'
    ) {
      return {
        valid: false,
        code: 'INVALID_PASSWORD_CHANGE_CHALLENGE',
        error: 'Invalid password-change challenge. Please sign in again.',
      };
    }

    return {
      valid: true,
      payload: decoded as PasswordChangeChallengePayload,
    };
  } catch (err: unknown) {
    if (err instanceof jwt.TokenExpiredError) {
      return {
        valid: false,
        code: 'PASSWORD_CHANGE_CHALLENGE_EXPIRED',
        error: 'Password-change verification has expired. Please sign in again.',
      };
    }
    return {
      valid: false,
      code: 'INVALID_PASSWORD_CHANGE_CHALLENGE',
      error: 'Invalid password-change challenge. Please sign in again.',
    };
  }
}
