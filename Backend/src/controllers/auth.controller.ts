import { Request, Response } from 'express';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config/env';
import { prisma, isDatabaseConnected, isPrismaErrorCode } from '../config/prisma';
import { IUser } from '../types/models';
import { AuthenticatedRequest, JwtPayload } from '../middleware/auth.middleware';
import { extractDeviceInfo } from '../utils/deviceIdentifier';
import { sessionService, recordDeviceResetAudit } from '../services/session.service';
import { writeAuditLog } from '../services/auditLog.service';
import { formatUserState, STARTING_CREDITS, toPublicDeviceBinding } from '../config/credits.config';
import { creditsLedgerService } from '../services/creditsLedger.service';
import {
  PROGRAMS,
  SPECIALIZATIONS,
  validateAcademicCombination,
  getProgramDuration,
  VENTURE_STAGES,
} from '../config/academicTaxonomy';
import { isCommonPassword } from '../utils/passwordSecurity';
import { generateCsrfToken } from '../middleware/csrf.middleware';
import { loginSecurityService } from '../services/loginSecurity.service';
import {
  hashPassword,
  verifyPassword,
  userRecordToIUser,
  defaultAssessment,
  defaultAnalysis,
  defaultClarity,
  defaultFocus,
  defaultRadar,
  defaultInvestigation,
  defaultSolver,
  defaultBuild,
  defaultNotifications,
  defaultAiWallet,
  toJsonInput,
} from '../utils/userMapper';
import { isSafeKey, isValidId } from '../utils/id';
import { getTrustedClientIp } from '../utils/clientIp';
import {
  generateTotpSecret,
  generateOtpauthUri,
  generateQrCodeDataUrl,
  encryptSecret,
  decryptSecret,
  verifyTotpCode,
  generateBackupCodes,
  hashBackupCode,
  findMatchingBackupCodeIndex,
  issueTotpLoginChallenge,
  verifyTotpLoginChallengeToken,
  isTotpLoginChallengeConsumedInMemory,
  markTotpLoginChallengeConsumedInMemory,
  issuePasswordChangeChallenge,
  verifyPasswordChangeChallengeToken,
} from '../services/totp.service';
import { isEmailConfigured, sendOtpEmail } from '../services/email.service';
import { emailOtpService } from '../services/emailOtp.service';
import { logger } from '../utils/logger';

/** 7-day cookie / token lifetime */
const COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Strict security guard for local development console OTP fallback.
 * ONLY permits console OTP logging if ALL three conditions hold:
 * 1. NODE_ENV is strictly 'development' (production, staging, test are strictly blocked)
 * 2. SMTP is unconfigured (!isEmailConfigured())
 * 3. ALLOW_DEV_CONSOLE_OTP is explicitly set to 'true'
 */
export const isDevConsoleOtpAllowed = (): boolean => {
  const currentEnv = process.env.NODE_ENV || config.nodeEnv;
  if (currentEnv !== 'development') {
    return false;
  }
  return process.env.ALLOW_DEV_CONSOLE_OTP === 'true' || config.allowDevConsoleOtp === true;
};

/**
 * Determines whether newly registered learner accounts must verify their email via 6-digit OTP
 * before receiving their welcome credit grant and active session.
 * - Production: required unless explicitly disabled via EMAIL_OTP_ENABLED=false.
 * - Development: required whenever email delivery or explicit dev console OTP is enabled.
 * - Test: enabled when email sender mock or EMAIL_OTP_ENABLED=true / REGISTRATION_EMAIL_OTP_ENABLED=true is active.
 */
export const isRegistrationEmailOtpRequired = (): boolean => {
  if (
    process.env.EMAIL_OTP_ENABLED === 'false' ||
    process.env.REGISTRATION_EMAIL_OTP_ENABLED === 'false'
  ) {
    return false;
  }
  const currentEnv = process.env.NODE_ENV || config.nodeEnv;
  if (currentEnv === 'production') {
    return true;
  }
  if (currentEnv === 'test') {
    return (
      process.env.REGISTRATION_EMAIL_OTP_ENABLED === 'true' ||
      process.env.EMAIL_OTP_ENABLED === 'true' ||
      isEmailConfigured()
    );
  }
  return (
    config.emailOtpEnabled ||
    isEmailConfigured() ||
    isDevConsoleOtpAllowed() ||
    process.env.REGISTRATION_EMAIL_OTP_ENABLED === 'true'
  );
};

/**
 * Shared helper that creates a persistent Email OTP challenge and dispatches it via SMTP
 * (or dev console fallback when explicitly opted in under development).
 */
async function dispatchEmailOtpChallenge(
  res: Response,
  user: { id: string; email: string; role?: string; track?: string },
  purpose: 'REGISTRATION' | 'UNVERIFIED_LOGIN',
  statusCode: number = 200,
  extraBody: Record<string, unknown> = {}
): Promise<{ sent: boolean; challengeId?: string; response: Response }> {
  if (!isEmailConfigured() && !isDevConsoleOtpAllowed()) {
    const response = res.status(503).json({
      error:
        'Email delivery service is currently not configured on this server. Please contact support.',
      code: 'EMAIL_SERVICE_UNCONFIGURED',
    });
    return { sent: false, response };
  }

  const challenge = await emailOtpService.createPersistentChallenge({
    id: String(user.id),
    email: user.email,
    role: user.role,
    track: user.track,
    purpose,
  });

  if (!isEmailConfigured()) {
    logger.info(`[DEV AUTH] Email OTP (${purpose}) for ${user.email}: ${challenge.plainOtp}`);
    console.log(
      `\n========================================\n[DEV AUTH] Email OTP (${purpose}) for ${user.email}: ${challenge.plainOtp}\n========================================\n`
    );
  } else {
    try {
      await sendOtpEmail(user.email, challenge.plainOtp);
    } catch {
      await emailOtpService.deletePersistentChallenge(challenge.challengeId);
      const response = res.status(500).json({
        error: 'Failed to send OTP verification email. Please try again later.',
        code: 'EMAIL_DELIVERY_FAILED',
      });
      return { sent: false, response };
    }
  }

  const response = res.status(statusCode).json({
    otpRequired: true,
    verificationRequired: true,
    purpose,
    challengeId: challenge.challengeId,
    maskedEmail: challenge.maskedEmail,
    expiresInSeconds: challenge.expiresInSeconds,
    resendCooldownSeconds: challenge.resendCooldownSeconds,
    ...extraBody,
  });
  return { sent: true, challengeId: challenge.challengeId, response };
}

/**
 * Generates a cryptographically signed JWT token with a 7-day expiration
 */
export const generateAuthToken = (
  userId: string,
  email: string,
  role: string = 'learner',
  sessionId?: string,
  deviceIdHash?: string
): string => {
  const normalizedRole =
    role === 'super_admin' || role === 'admin'
      ? 'admin'
      : role === 'evaluator'
        ? 'evaluator'
        : 'learner';
  return jwt.sign(
    {
      userId,
      email: email.toLowerCase().trim(),
      role: normalizedRole,
      ...(sessionId ? { sessionId } : {}),
      ...(deviceIdHash ? { deviceIdHash } : {}),
    },
    config.jwtSecret,
    {
      expiresIn: '7d',
    }
  );
};

/**
 * Sets the auth JWT as an httpOnly, Secure (in production), SameSite=Lax cookie.
 * Also issues a Double-Submit CSRF cookie for client-side state-changing requests.
 */
const setAuthCookie = (res: Response, token: string, req?: Request): void => {
  res.cookie('aiims_token', token, {
    httpOnly: true,
    secure: config.nodeEnv === 'production',
    sameSite: 'lax',
    maxAge: COOKIE_MAX_AGE_MS,
    path: '/',
  });
  if (req) {
    if (!req.cookies) {
      req.cookies = {};
    }
    req.cookies.aiims_token = token;
    try {
      generateCsrfToken(req, res, { overwrite: true });
    } catch {}
  }
};

/**
 * Returns true when the request comes from a native mobile app
 * (mobile clients send `X-Client: mobile` header).
 */
const isMobileClient = (req: Request): boolean =>
  (req.headers['x-client'] as string | undefined)?.toLowerCase() === 'mobile';

/**
 * Records a sign-in or registration event for the admin audit log. A failed sign-in for an
 * address without an account keeps the address, so repeated guessing is visible to admins.
 */
async function auditAuthEvent(
  req: Request,
  action: 'LOGIN_SUCCESS' | 'STAFF_LOGIN_SUCCESS' | 'LOGIN_FAILED' | 'ACCOUNT_REGISTERED',
  account: { id?: string | null; name?: string | null; email: string; role?: string | null },
  details: Record<string, unknown> = {}
): Promise<void> {
  await writeAuditLog({
    actor: account.id || account.email,
    actorName: account.name || undefined,
    actorRole: account.role || 'unknown',
    action,
    target: account.id || undefined,
    targetType: 'User',
    details: { email: account.email, clientIp: getTrustedClientIp(req), ...details },
  });
}

const auditLoginSuccess = (
  req: Request,
  user: Pick<IUser, 'id' | 'name' | 'email' | 'role'>
): Promise<void> =>
  auditAuthEvent(
    req,
    user.role === 'admin' || user.role === 'evaluator' ? 'STAFF_LOGIN_SUCCESS' : 'LOGIN_SUCCESS',
    { ...user, id: String(user.id) }
  );

/**
 * Strict One Account – One Device validation & session creation helper.
 */
async function verifyAndBindDevice(
  user: IUser,
  req: Request,
  res: Response
): Promise<{ success: boolean; sessionId?: string; deviceIdHash?: string }> {
  const devInfo = extractDeviceInfo(req);
  const userId = String(user.id || user._id);
  const binding = user.deviceBinding;

  // Administrative and staff roles (admin, evaluator) have multi-workstation access
  const isStaffRole = user.role === 'admin' || user.role === 'evaluator';
  if (isStaffRole) {
    if (binding?.activeSessionId) {
      await sessionService.revokeSession(binding.activeSessionId).catch(() => {});
    }
    const newSessionId = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + COOKIE_MAX_AGE_MS);
    await sessionService.createSession({
      sessionId: newSessionId,
      userId,
      deviceIdHash: devInfo.deviceIdHash,
      deviceName: devInfo.deviceName,
      platform: devInfo.platform,
      expiresAt,
    });
    const now = new Date();
    if (isValidId(userId)) {
      await prisma.user.update({
        where: { id: userId },
        data: {
          deviceIdHash: devInfo.deviceIdHash,
          deviceName: devInfo.deviceName,
          devicePlatform: devInfo.platform,
          deviceLastSeenAt: now,
          activeSessionId: newSessionId,
          bindingStatus: 'BOUND',
        },
      });
    }
    return { success: true, sessionId: newSessionId, deviceIdHash: devInfo.deviceIdHash };
  }

  const isBound = Boolean(
    binding &&
    binding.bindingStatus === 'BOUND' &&
    binding.deviceIdHash &&
    binding.deviceIdHash.trim().length > 0
  );

  if (isBound && binding) {
    if (binding.deviceIdHash !== devInfo.deviceIdHash) {
      let hasActiveSession = false;
      if (binding.activeSessionId) {
        const sess = await sessionService.getSession(binding.activeSessionId);
        if (sess && sess.status === 'ACTIVE' && sess.expiresAt > new Date()) {
          hasActiveSession = true;
        }
      }
      if (!hasActiveSession) {
        const anyActive = await sessionService.getActiveSessionForUser(userId);
        if (anyActive) {
          hasActiveSession = true;
        }
      }

      if (hasActiveSession) {
        res.status(403).json({
          error:
            'This account is already active on another device. Please log out from that device to continue.',
          code: 'ACCOUNT_ACTIVE_ANOTHER_DEVICE',
        });
        return { success: false };
      } else {
        res.status(403).json({
          error:
            'This account is registered to another device. Contact support for a device reset.',
          code: 'DEVICE_BOUND_ANOTHER_DEVICE',
        });
        return { success: false };
      }
    } else {
      if (binding.activeSessionId) {
        await sessionService.revokeSession(binding.activeSessionId);
      }
      const newSessionId = crypto.randomUUID();
      const expiresAt = new Date(Date.now() + COOKIE_MAX_AGE_MS);
      await sessionService.createSession({
        sessionId: newSessionId,
        userId,
        deviceIdHash: devInfo.deviceIdHash,
        deviceName: devInfo.deviceName,
        platform: devInfo.platform,
        expiresAt,
      });

      const now = new Date();
      binding.activeSessionId = newSessionId;
      binding.lastSeenAt = now;
      binding.deviceName = devInfo.deviceName;
      binding.platform = devInfo.platform;

      if (isValidId(userId)) {
        await prisma.user.update({
          where: { id: userId },
          data: {
            activeSessionId: newSessionId,
            deviceLastSeenAt: now,
            deviceName: devInfo.deviceName,
            devicePlatform: devInfo.platform,
          },
        });
      }
      return { success: true, sessionId: newSessionId, deviceIdHash: devInfo.deviceIdHash };
    }
  } else {
    const newSessionId = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + COOKIE_MAX_AGE_MS);
    await sessionService.createSession({
      sessionId: newSessionId,
      userId,
      deviceIdHash: devInfo.deviceIdHash,
      deviceName: devInfo.deviceName,
      platform: devInfo.platform,
      expiresAt,
    });

    const now = new Date();
    const newBinding = {
      deviceIdHash: devInfo.deviceIdHash,
      deviceName: devInfo.deviceName,
      platform: devInfo.platform,
      boundAt: now,
      lastSeenAt: now,
      activeSessionId: newSessionId,
      bindingStatus: 'BOUND' as const,
      resetAt: null,
      resetBy: null,
    };

    user.deviceBinding = newBinding;

    if (isValidId(userId)) {
      const bound = await prisma.user.updateMany({
        where: { id: userId, bindingStatus: { not: 'BOUND' } },
        data: {
          deviceIdHash: devInfo.deviceIdHash,
          deviceName: devInfo.deviceName,
          devicePlatform: devInfo.platform,
          deviceBoundAt: now,
          deviceLastSeenAt: now,
          activeSessionId: newSessionId,
          bindingStatus: 'BOUND',
          deviceResetAt: null,
          deviceResetBy: null,
        },
      });

      if (bound.count === 0) {
        res.status(403).json({
          error:
            'This account is already active on another device. Please log out from that device to continue.',
          code: 'ACCOUNT_ACTIVE_ANOTHER_DEVICE',
        });
        return { success: false };
      }
    }
    return { success: true, sessionId: newSessionId, deviceIdHash: devInfo.deviceIdHash };
  }
}

export const login = async (req: Request, res: Response) => {
  const { email, password } = req.body;

  if (!email || !email.trim() || !email.includes('@')) {
    return res.status(400).json({ error: 'Email or password is incorrect.' });
  }
  if (!password || !password.trim()) {
    return res.status(400).json({ error: 'Email or password is incorrect.' });
  }

  const normalizedEmail = email.trim().toLowerCase();
  if (!isSafeKey(normalizedEmail)) {
    return res.status(400).json({ error: 'Email or password is incorrect.' });
  }

  const clientIp = getTrustedClientIp(req);

  // Adaptive per-account brute-force and IP credential-stuffing check
  const securityCheck = loginSecurityService.checkLoginAttempt(normalizedEmail, clientIp);
  if (!securityCheck.allowed) {
    const retryAfter = securityCheck.retryAfterSeconds || 300;
    res.setHeader('Retry-After', retryAfter);
    return res.status(429).json({
      error: securityCheck.reason || 'Too many failed login attempts. Please try again later.',
      code: 'RATE_LIMIT_EXCEEDED',
      retryAfterSeconds: retryAfter,
    });
  }

  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const mobile = isMobileClient(req);

  try {
    const row = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (!row) {
      loginSecurityService.recordFailedLogin(normalizedEmail, clientIp);
      await auditAuthEvent(req, 'LOGIN_FAILED', { email: normalizedEmail });
      return res.status(401).json({ error: 'Email or password is incorrect.' });
    }

    const { match } = await verifyPassword(row.password, password);
    if (!match) {
      loginSecurityService.recordFailedLogin(normalizedEmail, clientIp);
      await auditAuthEvent(req, 'LOGIN_FAILED', row);
      return res.status(401).json({ error: 'Email or password is incorrect.' });
    }

    // Credentials verified successfully: reset account failure trackers
    loginSecurityService.recordSuccessfulLogin(normalizedEmail, clientIp);

    if (row.isActive === false) {
      return res.status(403).json({
        error: 'Account has been disabled. Please contact support.',
        code: 'ACCOUNT_DISABLED',
      });
    }

    const dbUser = userRecordToIUser(row);

    // The staff sign-in page is for evaluators and administrators only (BUG-034).
    // Checked before any session is created, so nothing is issued for the wrong portal.
    if (req.body?.portal === 'staff' && dbUser.role !== 'evaluator' && dbUser.role !== 'admin') {
      return res.status(403).json({
        error: 'This page is for evaluators and administrators. Please use the student sign-in.',
        code: 'USE_STUDENT_SIGN_IN',
      });
    }

    // Staff accounts with 2FA enabled must complete the second factor
    if ((dbUser.role === 'evaluator' || dbUser.role === 'admin') && dbUser.totp?.enabled) {
      const challenge = issueTotpLoginChallenge(String(dbUser.id));
      return res.status(200).json({
        totpRequired: true,
        totpChallengeToken: challenge.token,
        expiresInSeconds: challenge.expiresInSeconds,
        userId: String(dbUser.id),
        role: dbUser.role,
      });
    }

    // Unverified learners must complete Email OTP verification before any session is issued.
    // Verified learners proceed directly without recurring Email OTP prompts on login.
    if (dbUser.role === 'learner' && row.emailVerified === false) {
      const outcome = await dispatchEmailOtpChallenge(
        res,
        {
          id: String(dbUser.id),
          email: dbUser.email,
          role: dbUser.role,
          track: dbUser.track,
        },
        'UNVERIFIED_LOGIN',
        200,
        {
          message:
            'Please verify your email address using the 6-digit code sent to your inbox before signing in.',
        }
      );
      return outcome.response;
    }

    // Staff must meet the password rule that already applies to learner registration
    const hasWeakStaffPassword =
      (dbUser.role === 'evaluator' || dbUser.role === 'admin') && isCommonPassword(password);
    if (dbUser.mustChangePassword === true || hasWeakStaffPassword) {
      const pwChallenge = issuePasswordChangeChallenge(String(dbUser.id), dbUser.email, {
        totpVerified: false,
      });
      return res.status(200).json({
        mustChangePassword: true,
        passwordChangeRequired: true,
        passwordChangeChallengeToken: pwChallenge.token,
        expiresInSeconds: pwChallenge.expiresInSeconds,
        userId: String(dbUser.id),
        role: dbUser.role,
      });
    }

    const deviceResult = await verifyAndBindDevice(dbUser, req, res);
    if (!deviceResult.success) {
      return;
    }

    const token = generateAuthToken(
      String(dbUser.id),
      dbUser.email,
      dbUser.role,
      deviceResult.sessionId,
      deviceResult.deviceIdHash
    );
    setAuthCookie(res, token, req);
    await auditLoginSuccess(req, dbUser);
    const userState = formatUserState(dbUser);
    let academicProfile: any = undefined;
    let entrepreneurProfile: any = undefined;
    try {
      const uid = String(dbUser.id);
      if (dbUser.track === 'Entrepreneur') {
        const ep = await prisma.entrepreneurProfile.findUnique({ where: { userId: uid } });
        if (ep) entrepreneurProfile = ep;
      } else {
        const sp = await prisma.studentProfile.findUnique({ where: { userId: uid } });
        if (sp) academicProfile = sp;
      }
    } catch {}

    return res.json({
      ...(mobile ? { token } : {}),
      user: { ...userState.profile, track: dbUser.track },
      state: {
        ...userState,
        ...(academicProfile ? { academicProfile } : {}),
        ...(entrepreneurProfile ? { entrepreneurProfile } : {}),
      },
    });
  } catch (err: unknown) {
    logger.error('[AuthController] login error:', err);
    return res.status(500).json({ error: 'Sign in failed due to a database error.' });
  }
};

export const register = async (req: Request, res: Response) => {
  const requestId = (req.headers['x-request-id'] as string) || crypto.randomUUID();
  const {
    name,
    email,
    password,
    confirmPassword,
    track,
    educationCategory,
    instituteId,
    instituteName,
    stream,
    streamSubCategory,
    educationLevel,
    programId,
    programName,
    specializationId,
    specializationName,
    yearOfStudy,
    admissionYear,
    expectedGraduationYear,
    aiFamiliarity,
    aiUsageContexts,
    primaryGoal,
    // Entrepreneur-specific onboarding fields
    ventureName,
    industry,
    problemStatement,
    ventureStage,
    skillsToDevelop,
    businessChallenges,
    preferredSupport,
  } = req.body;

  // Mandatory track validation (Student or Entrepreneur)
  const normalizedTrack =
    typeof track === 'string' && track.trim().toLowerCase() === 'entrepreneur'
      ? 'Entrepreneur'
      : typeof track === 'string' && track.trim().toLowerCase() === 'student'
        ? 'Student'
        : undefined;

  if (!normalizedTrack) {
    return res.status(400).json({
      error: 'Track is required. Please select Student or Entrepreneur.',
      code: 'INVALID_INPUT',
      field: 'track',
    });
  }

  // Global feature flag enforcement: Entrepreneur mode is locked
  if (!config.entrepreneurModeEnabled && normalizedTrack === 'Entrepreneur') {
    return res.status(403).json({
      error: 'Entrepreneur mode is currently unavailable. Please register as a Student.',
      code: 'ENTREPRENEUR_MODE_LOCKED',
      field: 'track',
    });
  }

  // Account validation
  if (!email || !email.trim() || !email.includes('@') || !email.includes('.')) {
    return res.status(400).json({
      error: 'Enter a valid email address.',
      code: 'INVALID_INPUT',
      field: 'email',
    });
  }
  if (!name || !name.trim() || name.trim().length < 2) {
    return res.status(400).json({
      error: 'Please enter your full name.',
      code: 'INVALID_INPUT',
      field: 'name',
    });
  }
  if (!password || password.length < 8) {
    return res.status(400).json({
      error: 'Password must be at least 8 characters long.',
      code: 'INVALID_INPUT',
      field: 'password',
    });
  }
  if (isCommonPassword(password)) {
    return res.status(400).json({
      error: 'This password is too common or easily guessed. Please choose a more secure password.',
      code: 'INVALID_INPUT',
      field: 'password',
    });
  }
  if (confirmPassword && password !== confirmPassword) {
    return res.status(400).json({
      error: 'Passwords do not match.',
      code: 'INVALID_INPUT',
      field: 'confirmPassword',
    });
  }

  const currentCalendarYear = new Date().getFullYear();

  // Track-specific validation & cross-track pollution checks
  if (normalizedTrack === 'Student') {
    // Cross-track rejection: reject entrepreneur-only fields
    if (ventureStage || problemStatement) {
      return res.status(400).json({
        error: 'Entrepreneur venture fields are not permitted on the Student track.',
        code: 'INVALID_INPUT',
        field: 'ventureStage',
      });
    }

    const isBelow10th = educationCategory === 'BELOW_10TH';
    const is9th10th = educationCategory === 'CLASS_9_10';
    const isIntermediate = educationCategory === 'INTERMEDIATE';
    const isDiploma = educationCategory === 'DIPLOMA';

    // For Below 10th and 9th/10th: Do not request academic year, specialization, department, branch, degree-specific fields.
    // For Intermediate and Diploma: Do not request degree-specific fields.
    if (!isBelow10th && !is9th10th && !isIntermediate && !isDiploma) {
      if (!educationCategory) {
        // Legacy strict check (preserves existing tests where educationCategory is omitted)
        if (!stream || !['TECH', 'NON_TECH'].includes(stream)) {
          return res.status(400).json({
            error: 'Please select a valid academic stream.',
            code: 'INVALID_INPUT',
            field: 'stream',
          });
        }
        if (
          !educationLevel ||
          !['SCHOOL', 'UNDERGRADUATE', 'POSTGRADUATE', 'RESEARCH', 'GRADUATE'].includes(
            educationLevel
          )
        ) {
          return res.status(400).json({
            error: 'Please select a valid education level.',
            code: 'INVALID_INPUT',
            field: 'educationLevel',
          });
        }
        if (!programId) {
          return res.status(400).json({
            error: 'Please select your degree or program.',
            code: 'INVALID_INPUT',
            field: 'programId',
          });
        }
        if (!specializationId) {
          return res.status(400).json({
            error: 'Please select your branch or specialization.',
            code: 'INVALID_INPUT',
            field: 'specializationId',
          });
        }

        const duration = getProgramDuration(programId);
        if (!yearOfStudy || Number(yearOfStudy) < 1 || Number(yearOfStudy) > duration) {
          return res.status(400).json({
            error: `Please enter a valid year of study (1–${duration}) for this program.`,
            code: 'INVALID_INPUT',
            field: 'yearOfStudy',
          });
        }
        if (
          !admissionYear ||
          Number(admissionYear) < 1990 ||
          Number(admissionYear) > currentCalendarYear + 1
        ) {
          return res.status(400).json({
            error: `Please enter a valid admission year (up to ${currentCalendarYear + 1}).`,
            code: 'INVALID_INPUT',
            field: 'admissionYear',
          });
        }
        if (!expectedGraduationYear || Number(expectedGraduationYear) <= Number(admissionYear)) {
          return res.status(400).json({
            error: 'Expected graduation year must be after admission year.',
            code: 'INVALID_INPUT',
            field: 'expectedGraduationYear',
          });
        }

        // Taxonomy consistency check for Student track
        const taxonomyCheck = validateAcademicCombination(
          stream,
          educationLevel,
          programId,
          specializationId
        );
        if (!taxonomyCheck.valid) {
          return res.status(400).json({
            error: taxonomyCheck.reason || 'Invalid academic combination.',
            code: 'INVALID_INPUT',
            field: 'specializationId',
          });
        }
      }
    }
  } else if (normalizedTrack === 'Entrepreneur') {
    // Cross-track rejection: reject student-only academic fields
    if (
      stream ||
      educationLevel ||
      programId ||
      specializationId ||
      yearOfStudy ||
      educationCategory
    ) {
      return res.status(400).json({
        error: 'Student academic fields are not permitted on the Entrepreneur track.',
        code: 'INVALID_INPUT',
        field: 'stream',
      });
    }

    if (ventureStage && !VENTURE_STAGES.some((s) => s.value === ventureStage)) {
      return res.status(400).json({
        error: 'Invalid venture stage selected.',
        code: 'INVALID_INPUT',
        field: 'ventureStage',
      });
    }

    if (
      admissionYear &&
      expectedGraduationYear &&
      Number(expectedGraduationYear) <= Number(admissionYear)
    ) {
      return res.status(400).json({
        error: 'Expected graduation year must be after admission year.',
        code: 'INVALID_INPUT',
        field: 'expectedGraduationYear',
      });
    }
  }

  const normalizedEmail = email.trim().toLowerCase();
  if (!isSafeKey(normalizedEmail)) {
    return res.status(400).json({
      error: 'Enter a valid email address.',
      code: 'INVALID_INPUT',
      field: 'email',
    });
  }

  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
      requestId,
    });
  }

  const displayName = name.trim();
  const resolvedInstituteName =
    (typeof instituteName === 'string' && instituteName.trim()) ||
    (typeof (req.body as any)?.collegeName === 'string' && (req.body as any).collegeName.trim()) ||
    (typeof (req.body as any)?.college === 'string' && (req.body as any).college.trim()) ||
    '';
  const programInfo = programId ? PROGRAMS.find((p) => p.id === programId) : undefined;
  const specInfo = specializationId
    ? SPECIALIZATIONS.find((s) => s.id === specializationId)
    : undefined;

  // Student profile field resolution
  let finalStream = stream || 'TECH';
  let finalStreamSubCategory =
    streamSubCategory || (finalStream === 'TECH' ? 'CS_IT' : 'COMMERCE_FINANCE');
  let finalEducationLevel = educationLevel || 'UNDERGRADUATE';
  let finalProgramId = programId || 'btech';
  let finalProgramName = programName || programInfo?.label || 'B.Tech / Engineering';
  let finalSpecializationId = specializationId || 'cs';
  let finalSpecializationName = specializationName || specInfo?.label || 'Computer Science';
  let finalYearOfStudy = yearOfStudy ? Number(yearOfStudy) : 1;
  let finalAdmissionYear = admissionYear ? Number(admissionYear) : currentCalendarYear;
  let finalGraduationYear = expectedGraduationYear
    ? Number(expectedGraduationYear)
    : finalAdmissionYear + (programId ? getProgramDuration(programId) : 4);

  if (educationCategory === 'BELOW_10TH') {
    finalStream = 'NON_TECH';
    finalStreamSubCategory = 'GENERAL';
    finalEducationLevel = 'SCHOOL';
    finalProgramId = 'school_primary';
    finalProgramName = 'Below 10th';
    finalSpecializationId = 'general';
    finalSpecializationName = 'General School Education';
    finalYearOfStudy = 1;
    finalAdmissionYear = currentCalendarYear;
    finalGraduationYear = currentCalendarYear + 1;
  } else if (educationCategory === 'CLASS_9_10') {
    finalStream = 'NON_TECH';
    finalStreamSubCategory = 'GENERAL';
    finalEducationLevel = 'SCHOOL';
    finalProgramId = 'school_general';
    finalProgramName =
      programName || (yearOfStudy === 2 ? 'Class 10' : 'Class 9') || 'Class 9 / 10';
    finalSpecializationId = 'general';
    finalSpecializationName = 'General Secondary Education';
    finalYearOfStudy = yearOfStudy ? Number(yearOfStudy) : 1;
    finalAdmissionYear = currentCalendarYear;
    finalGraduationYear = currentCalendarYear + 1;
  } else if (educationCategory === 'INTERMEDIATE') {
    const isTech = ['mpc', 'bipc'].includes((specializationId || '').toLowerCase());
    finalStream = stream || (isTech ? 'TECH' : 'NON_TECH');
    finalStreamSubCategory = 'INTERMEDIATE';
    finalEducationLevel = 'SCHOOL';
    finalProgramId = 'intermediate';
    finalProgramName = programName || 'Intermediate (+2)';
    finalSpecializationId = specializationId || 'mpc';
    finalSpecializationName =
      specializationName || (specializationId ? specializationId.toUpperCase() : 'MPC');
    finalYearOfStudy = yearOfStudy ? Number(yearOfStudy) : 1;
    finalAdmissionYear = admissionYear ? Number(admissionYear) : currentCalendarYear;
    finalGraduationYear = expectedGraduationYear
      ? Number(expectedGraduationYear)
      : finalAdmissionYear + 2;
  } else if (educationCategory === 'DIPLOMA') {
    finalStream = stream || 'TECH';
    finalStreamSubCategory = 'DIPLOMA';
    finalEducationLevel = 'UNDERGRADUATE';
    finalProgramId = programId || 'diploma_tech';
    finalProgramName = programName || 'Polytechnic Diploma';
    finalSpecializationId = specializationId || 'diploma_cs';
    finalSpecializationName = specializationName || specInfo?.label || 'Diploma in Engineering';
    finalYearOfStudy = yearOfStudy ? Number(yearOfStudy) : 1;
    finalAdmissionYear = admissionYear ? Number(admissionYear) : currentCalendarYear;
    finalGraduationYear = expectedGraduationYear
      ? Number(expectedGraduationYear)
      : finalAdmissionYear + 3;
  } else if (educationCategory === 'DEGREE') {
    finalStream = stream || 'TECH';
    finalStreamSubCategory =
      streamSubCategory || (finalStream === 'TECH' ? 'CS_IT' : 'COMMERCE_FINANCE');
    finalEducationLevel = 'UNDERGRADUATE';
    finalProgramId = programId || 'btech';
    finalProgramName = programName || programInfo?.label || 'B.Tech / Engineering';
    finalSpecializationId = specializationId || 'cs';
    finalSpecializationName = specializationName || specInfo?.label || 'Computer Science';
    finalYearOfStudy = yearOfStudy ? Number(yearOfStudy) : 1;
    finalAdmissionYear = admissionYear ? Number(admissionYear) : currentCalendarYear;
    finalGraduationYear = expectedGraduationYear
      ? Number(expectedGraduationYear)
      : finalAdmissionYear + (programId ? getProgramDuration(programId) : 4);
  } else if (educationCategory === 'POSTGRADUATE') {
    finalStream = stream || 'TECH';
    finalStreamSubCategory = streamSubCategory || (finalStream === 'TECH' ? 'CS_IT' : 'MANAGEMENT');
    finalEducationLevel = 'POSTGRADUATE';
    finalProgramId = programId || 'mtech';
    finalProgramName = programName || programInfo?.label || 'M.Tech / Post-Graduate';
    finalSpecializationId = specializationId || 'mtech_cs';
    finalSpecializationName =
      specializationName || specInfo?.label || 'Computer Science & Engineering';
    finalYearOfStudy = yearOfStudy ? Number(yearOfStudy) : 1;
    finalAdmissionYear = admissionYear ? Number(admissionYear) : currentCalendarYear;
    finalGraduationYear = expectedGraduationYear
      ? Number(expectedGraduationYear)
      : finalAdmissionYear + (programId ? getProgramDuration(programId) : 2);
  }

  const requireEmailVerification = isRegistrationEmailOtpRequired();
  if (requireEmailVerification && !isEmailConfigured() && !isDevConsoleOtpAllowed()) {
    return res.status(503).json({
      error:
        'Email delivery service is currently not configured on this server. Please contact support.',
      code: 'EMAIL_SERVICE_UNCONFIGURED',
    });
  }

  try {
    const hashedPassword = await hashPassword(password);

    // Atomic PostgreSQL transaction
    const txResult = await prisma.$transaction(async (tx) => {
      // 1. Email uniqueness check inside transaction
      const existingUser = await tx.user.findUnique({ where: { email: normalizedEmail } });
      if (existingUser) {
        if (existingUser.role === 'learner' && existingUser.emailVerified === false) {
          const err = new Error(
            'An unverified account with this email already exists. Please sign in to complete email verification.'
          );
          (err as any).code = 'EMAIL_ALREADY_EXISTS';
          (err as any).field = 'email';
          throw err;
        }
        const err = new Error('An account with this email already exists. Please sign in.');
        (err as any).code = 'EMAIL_ALREADY_EXISTS';
        (err as any).field = 'email';
        throw err;
      }

      // 2. Verify optional instituteId against Institute table cleanly
      let cleanInstituteId: string | null = null;
      if (
        normalizedTrack === 'Student' &&
        instituteId &&
        typeof instituteId === 'string' &&
        instituteId.trim().length > 0
      ) {
        const trimmedInst = instituteId.trim();
        if (isValidId(trimmedInst) && trimmedInst !== 'inst-099') {
          const inst = await tx.institute.findUnique({ where: { id: trimmedInst } });
          if (inst) {
            cleanInstituteId = inst.id;
          }
        }
      }

      // 3. Create User record
      const defaultAudience = normalizedTrack === 'Entrepreneur' ? 'entrepreneur' : 'student';
      const createdUser = await tx.user.create({
        data: {
          name: displayName,
          email: normalizedEmail,
          password: hashedPassword,
          role: 'learner',
          emailVerified: !requireEmailVerification,
          emailVerifiedAt: requireEmailVerification ? null : new Date(),
          track: normalizedTrack,
          college:
            normalizedTrack === 'Entrepreneur'
              ? ventureName && ventureName.trim().length > 0
                ? ventureName.trim()
                : 'Independent Founder'
              : resolvedInstituteName.length > 0
                ? resolvedInstituteName
                : cleanInstituteId
                  ? 'Verified Partner Institute'
                  : 'Independent Learner',
          targetGoal:
            primaryGoal ||
            (normalizedTrack === 'Entrepreneur'
              ? 'Build & Scale AI Ventures'
              : 'Explore AI Architectures & Intelligence'),
          stage: 'Knowing',
          xpPoints: 100,
          aiimsCredits: 0,
          assessmentStatus: 'not_started',
          assessmentData: toJsonInput(defaultAssessment()),
          analysisData: toJsonInput(defaultAnalysis()),
          clarityData: toJsonInput(defaultClarity()),
          focusData: toJsonInput(defaultFocus()),
          radarData: toJsonInput(defaultRadar()),
          investigationData: toJsonInput(defaultInvestigation()),
          solverData: toJsonInput(defaultSolver()),
          buildData: toJsonInput(defaultBuild()),
          relevanceData: toJsonInput({ status: 'locked' }),
          mentorData: toJsonInput({ status: 'locked' }),
          transactionsData: toJsonInput([]),
          notificationsData: toJsonInput(defaultNotifications()),
          aiWalletData: toJsonInput({
            ...defaultAiWallet(),
            audienceMode: defaultAudience,
          }),
        },
      });

      // 4. Initial credit ledger: when verification is required, defer the +500 AC welcome grant
      // until Email OTP verification succeeds so unverified signups never accrue credits.
      if (!requireEmailVerification && createdUser.role === 'learner' && STARTING_CREDITS > 0) {
        const welcomeGrant = await creditsLedgerService.grantInitialStudentCreditsWithClient(
          tx,
          createdUser.id,
          STARTING_CREDITS
        );
        if (!welcomeGrant.success) {
          throw new Error(
            welcomeGrant.error || 'Failed to record initial student credit allocation.'
          );
        }
      }

      let studentProfileDoc: any = null;
      let cohortDoc: { id: string; displayName: string } | null = null;
      let entrepreneurProfileDoc: any = null;

      if (normalizedTrack === 'Student') {
        // 5a. Cohort tracking / upsert
        try {
          const cohortShortCode = `${finalProgramId.toUpperCase()}-${finalSpecializationId.toUpperCase()}-${finalAdmissionYear}-${finalGraduationYear}`;
          const cohortDisplayName = `${finalProgramName} · ${finalSpecializationName} · ${finalAdmissionYear}–${finalGraduationYear}`;

          const existingCohort = await tx.cohort.findFirst({
            where: {
              instituteId: cleanInstituteId,
              stream: finalStream,
              educationLevel: finalEducationLevel,
              programId: finalProgramId,
              specializationId: finalSpecializationId,
              admissionYear: finalAdmissionYear,
              graduationYear: finalGraduationYear,
            },
          });

          if (existingCohort) {
            cohortDoc = await tx.cohort.update({
              where: { id: existingCohort.id },
              data: { studentCount: { increment: 1 } },
            });
          } else {
            cohortDoc = await tx.cohort.create({
              data: {
                instituteId: cleanInstituteId,
                instituteName: resolvedInstituteName || 'Unknown',
                stream: finalStream,
                educationLevel: finalEducationLevel,
                programId: finalProgramId,
                programName: finalProgramName,
                specializationId: finalSpecializationId,
                specializationName: finalSpecializationName,
                admissionYear: finalAdmissionYear,
                graduationYear: finalGraduationYear,
                displayName: cohortDisplayName,
                shortCode: cohortShortCode,
                assessmentVersion: 'v1.0',
                studentCount: 1,
              },
            });
          }
        } catch (cohortErr) {
          console.warn(`[Auth] [${requestId}] Cohort upsert warning:`, cohortErr);
        }

        // 6a. Create StudentProfile
        studentProfileDoc = await tx.studentProfile.create({
          data: {
            userId: createdUser.id,
            fullName: displayName,
            track: 'Student',
            instituteId: cleanInstituteId,
            instituteName: resolvedInstituteName || null,
            stream: finalStream,
            streamSubCategory: finalStreamSubCategory,
            educationLevel: finalEducationLevel,
            programId: finalProgramId,
            programName: finalProgramName,
            specializationId: finalSpecializationId,
            specializationName: finalSpecializationName,
            yearOfStudy: finalYearOfStudy,
            admissionYear: finalAdmissionYear,
            expectedGraduationYear: finalGraduationYear,
            cohortId: cohortDoc ? cohortDoc.id : null,
            aiFamiliarity: aiFamiliarity || null,
            aiUsageContexts: Array.isArray(aiUsageContexts) ? aiUsageContexts : [],
            primaryGoal: primaryGoal || null,
            isComplete: true,
          },
        });
      } else {
        // 6b. Create EntrepreneurProfile
        entrepreneurProfileDoc = await tx.entrepreneurProfile.create({
          data: {
            userId: createdUser.id,
            fullName: displayName,
            ventureName:
              ventureName && ventureName.trim().length > 0
                ? ventureName.trim()
                : 'Ideation / Not started',
            industry: industry || 'Other / Interdisciplinary',
            problemStatement: problemStatement || null,
            ventureStage: ventureStage || 'exploring_idea',
            primaryGoal: primaryGoal || 'BUILD_AI_PRODUCT',
            skillsToDevelop: Array.isArray(skillsToDevelop) ? skillsToDevelop : [],
            businessChallenges: Array.isArray(businessChallenges) ? businessChallenges : [],
            preferredSupport: Array.isArray(preferredSupport) ? preferredSupport : [],
            isComplete: true,
          },
        });
      }

      const refreshedUser =
        (await tx.user.findUnique({ where: { id: createdUser.id } })) || createdUser;

      return {
        createdUser: refreshedUser,
        studentProfile: studentProfileDoc,
        cohortDoc,
        entrepreneurProfile: entrepreneurProfileDoc,
      };
    });

    const finalDbUser = userRecordToIUser(txResult.createdUser);

    await auditAuthEvent(
      req,
      'ACCOUNT_REGISTERED',
      { ...finalDbUser, id: String(finalDbUser.id) },
      { track: finalDbUser.track }
    );

    if (requireEmailVerification) {
      const outcome = await dispatchEmailOtpChallenge(
        res,
        {
          id: String(finalDbUser.id),
          email: finalDbUser.email,
          role: finalDbUser.role,
          track: finalDbUser.track,
        },
        'REGISTRATION',
        201,
        {
          message:
            'Account created. Enter the 6-digit verification code sent to your email to activate your account.',
        }
      );
      if (!outcome.sent) {
        // Roll back the unverified registration if initial OTP email failed to send
        try {
          if (txResult.cohortDoc?.id) {
            await prisma.cohort.update({
              where: { id: txResult.cohortDoc.id },
              data: { studentCount: { decrement: 1 } },
            });
          }
          await prisma.user.delete({ where: { id: txResult.createdUser.id } });
        } catch (cleanupErr) {
          console.warn(
            `[Auth] [${requestId}] Rollback warning after OTP send failure:`,
            cleanupErr
          );
        }
      }
      return outcome.response;
    }

    // Bind this device now, exactly as sign-in does
    const deviceResult = await verifyAndBindDevice(finalDbUser, req, res);
    if (!deviceResult.success) {
      return;
    }
    const token = generateAuthToken(
      String(finalDbUser.id),
      finalDbUser.email,
      finalDbUser.role,
      deviceResult.sessionId,
      deviceResult.deviceIdHash
    );
    setAuthCookie(res, token, req);
    const userState = formatUserState(finalDbUser);

    if (normalizedTrack === 'Student' && txResult.studentProfile) {
      return res.status(201).json({
        ...(isMobileClient(req) ? { token } : {}),
        user: { ...userState.profile, track: 'Student' },
        state: {
          ...userState,
          academicProfile: {
            id: String(txResult.studentProfile.id),
            track: 'Student',
            stream: txResult.studentProfile.stream,
            streamSubCategory: txResult.studentProfile.streamSubCategory,
            educationLevel: txResult.studentProfile.educationLevel,
            programId: txResult.studentProfile.programId,
            programName: txResult.studentProfile.programName,
            specializationId: txResult.studentProfile.specializationId,
            specializationName: txResult.studentProfile.specializationName,
            yearOfStudy: txResult.studentProfile.yearOfStudy,
            admissionYear: txResult.studentProfile.admissionYear,
            expectedGraduationYear: txResult.studentProfile.expectedGraduationYear,
            instituteName: txResult.studentProfile.instituteName,
            cohortId: txResult.cohortDoc ? String(txResult.cohortDoc.id) : undefined,
            cohortDisplayName: txResult.cohortDoc?.displayName,
            aiFamiliarity: txResult.studentProfile.aiFamiliarity,
            aiUsageContexts: txResult.studentProfile.aiUsageContexts,
            primaryGoal: txResult.studentProfile.primaryGoal,
            isComplete: true,
          },
        },
      });
    } else {
      return res.status(201).json({
        ...(isMobileClient(req) ? { token } : {}),
        user: { ...userState.profile, track: 'Entrepreneur' },
        state: {
          ...userState,
          aiWallet: {
            ...userState.aiWallet,
            audienceMode: 'entrepreneur',
          },
          entrepreneurProfile: {
            id: String(txResult.entrepreneurProfile.id),
            fullName: txResult.entrepreneurProfile.fullName,
            ventureName: txResult.entrepreneurProfile.ventureName,
            industry: txResult.entrepreneurProfile.industry,
            problemStatement: txResult.entrepreneurProfile.problemStatement,
            ventureStage: txResult.entrepreneurProfile.ventureStage,
            primaryGoal: txResult.entrepreneurProfile.primaryGoal,
            skillsToDevelop: txResult.entrepreneurProfile.skillsToDevelop,
            businessChallenges: txResult.entrepreneurProfile.businessChallenges,
            preferredSupport: txResult.entrepreneurProfile.preferredSupport,
            isComplete: true,
          },
        },
      });
    }
  } catch (err: any) {
    logger.error(`[AuthController] [${requestId}] register error:`, err);
    if (err?.code === 'EMAIL_ALREADY_EXISTS' || isPrismaErrorCode(err, 'P2002')) {
      return res.status(400).json({
        error: 'An account with this email already exists. Please sign in.',
        code: 'EMAIL_ALREADY_EXISTS',
        field: 'email',
      });
    }
    return res.status(500).json({
      error: 'Database operation failed during user registration.',
      code: 'DATABASE_FAILURE',
    });
  }
};

export const getProfile = (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) {
    return res.status(401).json({ error: 'No active session.', code: 'UNAUTHORIZED' });
  }
  return res.json({
    id: String(req.user.id || req.user._id),
    name: req.user.name,
    email: req.user.email,
    role: req.user.role,
    track: req.user.track,
    college: req.user.college || 'Engineering & Technology College',
    targetGoal: req.user.targetGoal,
    stage: req.user.stage,
    xpPoints: req.user.xpPoints,
    aiimsCredits: req.user.aiimsCredits,
    deviceBinding: toPublicDeviceBinding(req.user.deviceBinding),
  });
};

/**
 * GET /auth/me — lightweight "who am I" endpoint for session restoration on page load.
 */
export const getMe = async (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) {
    return res.status(401).json({ error: 'No active session.', code: 'UNAUTHORIZED' });
  }
  const userState = formatUserState(req.user);
  const userId = String(req.user.id || req.user._id);

  let academicProfile: any = undefined;
  let entrepreneurProfile: any = undefined;

  try {
    if (req.user.track === 'Entrepreneur') {
      const ep = await prisma.entrepreneurProfile.findUnique({ where: { userId } });
      if (ep) entrepreneurProfile = ep;
    } else {
      const sp = await prisma.studentProfile.findUnique({ where: { userId } });
      if (sp) academicProfile = sp;
    }
  } catch {}

  return res.json({
    id: userId,
    name: req.user.name,
    email: req.user.email,
    role: req.user.role,
    track: req.user.track,
    college: req.user.college || 'Engineering & Technology College',
    targetGoal: req.user.targetGoal,
    stage: req.user.stage,
    xpPoints: req.user.xpPoints,
    aiimsCredits: req.user.aiimsCredits,
    user: { ...userState.profile, track: req.user.track },
    state: {
      ...userState,
      ...(academicProfile ? { academicProfile } : {}),
      ...(entrepreneurProfile ? { entrepreneurProfile } : {}),
    },
  });
};

/**
 * POST /auth/logout — clears the auth cookie and invalidates the session.
 */
export const logout = async (req: Request, res: Response) => {
  try {
    const authReq = req as AuthenticatedRequest;
    let sessionId = authReq.sessionId;

    if (!sessionId) {
      const authHeader = req.headers.authorization || (req.headers['x-auth-token'] as string);
      const cookieToken = req.cookies?.aiims_token;
      const rawToken = authHeader || cookieToken || '';
      const token = rawToken.startsWith('Bearer ') ? rawToken.slice(7).trim() : rawToken.trim();
      if (token) {
        try {
          const decoded = jwt.decode(token) as JwtPayload;
          if (decoded?.sessionId) {
            sessionId = decoded.sessionId;
          }
        } catch {}
      }
    }

    if (sessionId) {
      await sessionService.revokeSession(sessionId);
    }

    const user = authReq.user;
    if (user && user.deviceBinding) {
      user.deviceBinding.activeSessionId = null;
      user.deviceBinding.lastSeenAt = new Date();
    }

    if (isDatabaseConnected()) {
      const targetId = user ? String(user.id || user._id) : null;
      if (targetId && isValidId(targetId)) {
        await prisma.user
          .updateMany({
            where: { id: targetId },
            data: { activeSessionId: null, deviceLastSeenAt: new Date() },
          })
          .catch(() => {});
      } else if (sessionId) {
        const sess = await sessionService.getSession(sessionId);
        if (sess?.userId && isValidId(sess.userId)) {
          await prisma.user
            .updateMany({
              where: { id: sess.userId },
              data: { activeSessionId: null, deviceLastSeenAt: new Date() },
            })
            .catch(() => {});
        }
      }
    }

    res.clearCookie('aiims_token', {
      httpOnly: true,
      secure: config.nodeEnv === 'production',
      sameSite: 'lax',
      path: '/',
    });
    res.clearCookie('aiims_csrf', {
      httpOnly: false,
      secure: config.nodeEnv === 'production',
      sameSite: 'lax',
      path: '/',
    });
    return res.json({ success: true, message: 'Signed out successfully.' });
  } catch (err) {
    console.error('Logout error:', err);
    res.clearCookie('aiims_token', {
      httpOnly: true,
      secure: config.nodeEnv === 'production',
      sameSite: 'lax',
      path: '/',
    });
    res.clearCookie('aiims_csrf', {
      httpOnly: false,
      secure: config.nodeEnv === 'production',
      sameSite: 'lax',
      path: '/',
    });
    return res.json({ success: true, message: 'Signed out.' });
  }
};

/**
 * POST /admin/users/:userId/device-reset
 * Resets device binding for a user, revoking all active sessions and allowing them to bind a new device.
 * Strictly protected: requires role 'admin'.
 */
export const resetUserDevice = async (req: AuthenticatedRequest, res: Response) => {
  const adminUser = req.user;
  if (!adminUser || adminUser.role !== 'admin') {
    return res.status(403).json({
      error: 'Access denied: administrator privileges required to reset device binding.',
      code: 'ADMIN_REQUIRED',
    });
  }

  const targetUserId = req.params.userId || req.body.userId;
  if (!targetUserId || typeof targetUserId !== 'string') {
    return res.status(400).json({
      error: 'Target user ID is required.',
      code: 'USER_ID_REQUIRED',
    });
  }

  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  let targetRow = null;
  if (isValidId(targetUserId)) {
    targetRow = await prisma.user.findUnique({ where: { id: targetUserId.trim() } });
  }
  if (!targetRow && isSafeKey(targetUserId.toLowerCase().trim())) {
    targetRow = await prisma.user.findUnique({
      where: { email: targetUserId.toLowerCase().trim() },
    });
  }

  if (!targetRow) {
    return res.status(404).json({
      error: 'User not found.',
      code: 'USER_NOT_FOUND',
    });
  }

  const prevHash = targetRow.deviceIdHash || '';
  const prevName = targetRow.deviceName || '';
  const reason = req.body.reason || 'Administrator device reset requested';
  const finalUserId = String(targetRow.id);

  await sessionService.revokeAllUserSessions(finalUserId);

  const now = new Date();
  await prisma.user.update({
    where: { id: finalUserId },
    data: {
      deviceIdHash: '',
      deviceName: '',
      devicePlatform: 'web',
      deviceBoundAt: null,
      deviceLastSeenAt: null,
      activeSessionId: null,
      bindingStatus: 'UNBOUND',
      deviceResetAt: now,
      deviceResetBy: String(adminUser.id || adminUser._id),
    },
  });

  await recordDeviceResetAudit({
    targetUserId: finalUserId,
    adminUserId: String(adminUser.id || adminUser._id),
    adminEmail: adminUser.email,
    previousDeviceIdHash: prevHash,
    previousDeviceName: prevName,
    reason,
  });

  return res.json({
    success: true,
    message: 'Device binding successfully reset. The user may now bind a new device.',
    userId: finalUserId,
  });
};

export const updateProfile = async (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required.', code: 'UNAUTHORIZED' });
  }
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const { name, college, targetGoal } = req.body;
  const userId = String(req.user.id || req.user._id);

  const updatedRow = await prisma.user.update({
    where: { id: userId },
    data: {
      ...(name ? { name } : {}),
      ...(college ? { college } : {}),
      ...(targetGoal ? { targetGoal } : {}),
    },
  });
  const mapped = userRecordToIUser(updatedRow);
  req.user = mapped;

  return res.json({
    id: String(mapped.id),
    name: mapped.name,
    email: mapped.email,
    role: mapped.role,
    college: mapped.college,
    targetGoal: mapped.targetGoal,
    stage: mapped.stage,
    xpPoints: mapped.xpPoints,
    aiimsCredits: mapped.aiimsCredits,
  });
};

/**
 * POST /auth/set-password
 * Hardened password setup / change endpoint:
 *  - Enforces loginSecurityService IP/account rate-limiting and failure recording.
 *  - Supports:
 *    1. One-time SHA-256 inviteToken activation (`usedInviteFlow`).
 *    2. Authenticated session (`req.user`) password change with matching account & currentPassword.
 *    3. Unauthenticated `mustChangePassword` flow ONLY with a cryptographically signed,
 *       short-lived, single-use `password_change_required` challenge issued after login (+ TOTP).
 *  - Executes locking (`SELECT ... FOR UPDATE`), fresh-row validation, backup-code/attempt
 *    updates, challenge consumption (`auditLog`), password change, and prior session revocation
 *    atomically inside `prisma.$transaction`.
 */
export const setPassword = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const {
      email,
      userId: bodyUserId,
      inviteToken,
      passwordChangeChallengeToken,
      challengeToken,
      currentPassword,
      newPassword,
      totpCode,
    } = body;

    if (typeof newPassword !== 'string' || newPassword.length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters long.' });
    }
    if (isCommonPassword(newPassword)) {
      return res.status(400).json({
        error:
          'This password is too common or easily guessed. Please choose a more secure password.',
      });
    }

    const hasInviteTokenField = inviteToken !== undefined;
    if (hasInviteTokenField && (typeof inviteToken !== 'string' || !inviteToken.trim())) {
      return res.status(400).json({ error: 'Invalid invite token.' });
    }

    const rawBodyEmail =
      email !== undefined
        ? typeof email === 'string'
          ? email.toLowerCase().trim()
          : ''
        : undefined;
    if (
      rawBodyEmail !== undefined &&
      (!rawBodyEmail || !isSafeKey(rawBodyEmail) || !rawBodyEmail.includes('@'))
    ) {
      return res.status(400).json({ error: 'Invalid email address.' });
    }

    const hasInviteToken = typeof inviteToken === 'string' && inviteToken.trim().length > 0;
    const rawChallengeToken = passwordChangeChallengeToken ?? challengeToken;
    const hasChallengeToken =
      typeof rawChallengeToken === 'string' && rawChallengeToken.trim().length > 0;
    const clientIp = getTrustedClientIp(req);

    // Reject expired/revoked/invalid session auth on non-invite requests instead of falling back
    if (!hasInviteToken && req.authError && !req.user) {
      return res.status(req.authError.status).json({
        error: req.authError.error,
        code: req.authError.code,
      });
    }

    if ((hasInviteToken && hasChallengeToken) || (req.user && hasChallengeToken)) {
      return res.status(400).json({
        error: 'Provide a single authorization method for password update.',
        code: 'INVALID_INPUT',
      });
    }

    type AuthMode =
      | { kind: 'invite'; email: string; tokenHash: string }
      | { kind: 'session'; userId: string; email: string; currentPassword: string }
      | {
          kind: 'challenge';
          userId: string;
          email: string;
          jti: string;
          totpVerified: boolean;
          currentPassword?: string;
        };

    let authMode: AuthMode;

    if (hasInviteToken) {
      if (!rawBodyEmail) {
        return res.status(400).json({ error: 'Invalid email address.' });
      }
      const tokenHash = crypto
        .createHash('sha256')
        .update((inviteToken as string).trim())
        .digest('hex');
      authMode = { kind: 'invite', email: rawBodyEmail, tokenHash };
    } else if (req.user) {
      const authUserId = String(req.user.id || req.user._id || '').trim();
      const authEmail = (req.user.email || '').toLowerCase().trim();
      if (!authUserId || !isValidId(authUserId) || !authEmail || !isSafeKey(authEmail)) {
        return res.status(401).json({ error: 'Authentication required.', code: 'UNAUTHORIZED' });
      }
      if (rawBodyEmail !== undefined && rawBodyEmail !== authEmail) {
        loginSecurityService.recordFailedLogin(rawBodyEmail, clientIp);
        return res.status(403).json({
          error: 'You may only update the password for your own authenticated account.',
          code: 'FORBIDDEN',
        });
      }
      if (typeof currentPassword !== 'string' || !currentPassword) {
        loginSecurityService.recordFailedLogin(authEmail, clientIp);
        return res.status(400).json({ error: 'Current password is required.' });
      }
      authMode = { kind: 'session', userId: authUserId, email: authEmail, currentPassword };
    } else {
      // Unauthenticated non-invite callers MUST supply a signed, single-use password-change challenge
      const challengeCheck = verifyPasswordChangeChallengeToken(rawChallengeToken);
      if (!challengeCheck.valid) {
        if (challengeCheck.code === 'AUTHENTICATION_REQUIRED' && rawBodyEmail) {
          loginSecurityService.recordFailedLogin(rawBodyEmail, clientIp);
        }
        return res.status(401).json({
          error: challengeCheck.error,
          code: challengeCheck.code,
        });
      }

      const challengeUserId = challengeCheck.payload.userId.trim();
      const challengeEmail = challengeCheck.payload.email.toLowerCase().trim();
      if (
        !isValidId(challengeUserId) ||
        !isSafeKey(challengeEmail) ||
        !challengeEmail.includes('@')
      ) {
        return res.status(401).json({
          error: 'Invalid password-change challenge. Please sign in again.',
          code: 'INVALID_PASSWORD_CHANGE_CHALLENGE',
        });
      }

      if (rawBodyEmail !== undefined && rawBodyEmail !== challengeEmail) {
        return res.status(401).json({
          error: 'Password-change challenge does not match the specified account.',
          code: 'INVALID_PASSWORD_CHANGE_CHALLENGE',
        });
      }

      if (
        bodyUserId !== undefined &&
        bodyUserId !== null &&
        String(bodyUserId).trim() !== '' &&
        (typeof bodyUserId !== 'string' || bodyUserId.trim() !== challengeUserId)
      ) {
        return res.status(401).json({
          error: 'Password-change challenge does not match the specified account.',
          code: 'INVALID_PASSWORD_CHANGE_CHALLENGE',
        });
      }

      authMode = {
        kind: 'challenge',
        userId: challengeUserId,
        email: challengeEmail,
        jti: challengeCheck.payload.jti,
        totpVerified: challengeCheck.payload.totpVerified,
        ...(typeof currentPassword === 'string' && currentPassword ? { currentPassword } : {}),
      };
    }

    const securityCheck = loginSecurityService.checkLoginAttempt(authMode.email, clientIp);
    if (!securityCheck.allowed) {
      const retryAfter = securityCheck.retryAfterSeconds || 300;
      res.setHeader('Retry-After', retryAfter);
      return res.status(429).json({
        error:
          securityCheck.reason ||
          'Too many failed authentication attempts. Please try again later.',
        code: 'RATE_LIMIT_EXCEEDED',
        retryAfterSeconds: retryAfter,
      });
    }

    if (!isDatabaseConnected()) {
      return res.status(503).json({
        error: 'Database service unavailable. PostgreSQL connection is required.',
        code: 'DATABASE_UNAVAILABLE',
      });
    }

    // Resolve immutable target user ID before locking; pre-hash password outside the lock
    let lockTargetId: string;
    if (authMode.kind === 'invite') {
      const preRow = await prisma.user.findUnique({
        where: { email: authMode.email },
        select: { id: true },
      });
      if (!preRow) {
        loginSecurityService.recordFailedLogin(authMode.email, clientIp);
        return res
          .status(400)
          .json({ error: 'Invalid or expired set-password token / credentials.' });
      }
      lockTargetId = String(preRow.id);
    } else {
      lockTargetId = authMode.userId;
    }

    const hashedPassword = await hashPassword(newPassword);
    const trimmedTotp = typeof totpCode === 'string' ? totpCode.trim() : '';

    const txOutcome = await prisma.$transaction(async (tx) => {
      if (typeof (tx as any).$executeRaw === 'function') {
        await tx.$executeRaw`SELECT id FROM "users" WHERE id = ${lockTargetId} FOR UPDATE`;
      }

      if (authMode.kind === 'challenge') {
        const usedInDb = await tx.auditLog.findFirst({
          where: {
            actor: lockTargetId,
            action: 'PASSWORD_CHANGE_CHALLENGE_CONSUMED',
            target: authMode.jti,
          },
        });
        if (usedInDb) {
          return { kind: 'CHALLENGE_USED' as const };
        }
      }

      const freshRow = await tx.user.findUnique({ where: { id: lockTargetId } });
      if (!freshRow) {
        return { kind: 'USER_NOT_FOUND' as const };
      }

      if (authMode.kind === 'invite') {
        if (
          freshRow.isActive === false ||
          freshRow.email.toLowerCase().trim() !== authMode.email ||
          freshRow.inviteToken !== authMode.tokenHash ||
          !freshRow.inviteTokenExpires ||
          freshRow.inviteTokenExpires <= new Date()
        ) {
          return { kind: 'INVALID_INVITE' as const };
        }
      } else if (freshRow.isActive === false) {
        return { kind: 'ACCOUNT_DISABLED' as const };
      } else if (authMode.kind === 'session') {
        if (freshRow.email.toLowerCase().trim() !== authMode.email) {
          return { kind: 'FORBIDDEN_EMAIL' as const };
        }
        const { match } = await verifyPassword(freshRow.password, authMode.currentPassword);
        if (!match) {
          return { kind: 'BAD_CURRENT_PASSWORD' as const };
        }
      } else {
        if (freshRow.email.toLowerCase().trim() !== authMode.email) {
          return { kind: 'INVALID_CHALLENGE' as const };
        }
        if (freshRow.mustChangePassword !== true) {
          return { kind: 'CHALLENGE_USED' as const };
        }
        if (authMode.currentPassword) {
          const { match } = await verifyPassword(freshRow.password, authMode.currentPassword);
          if (!match) {
            return { kind: 'BAD_CURRENT_PASSWORD' as const };
          }
        }
      }

      const isStaffWithTotp =
        (freshRow.role === 'evaluator' || freshRow.role === 'admin') &&
        Boolean(freshRow.totpEnabled);
      let consumedBackupHashes: string[] | undefined;

      if (authMode.kind === 'challenge' && isStaffWithTotp && !authMode.totpVerified) {
        return { kind: 'TOTP_REQUIRED' as const };
      }

      // Invite acceptance for an already TOTP-enrolled staff member still validates 2FA atomically
      if (authMode.kind === 'invite' && isStaffWithTotp) {
        if (freshRow.totpLockedUntil && freshRow.totpLockedUntil > new Date()) {
          const waitSecs = Math.ceil((freshRow.totpLockedUntil.getTime() - Date.now()) / 1000);
          return { kind: 'TOTP_LOCKED' as const, waitSecs };
        }

        if (!trimmedTotp) {
          return { kind: 'TOTP_REQUIRED' as const };
        }

        if (!freshRow.totpEncryptedSecret) {
          return { kind: 'DECRYPT_ERROR' as const };
        }

        let plainSecret: string;
        try {
          plainSecret = decryptSecret(freshRow.totpEncryptedSecret);
        } catch {
          return { kind: 'DECRYPT_ERROR' as const };
        }

        let totpVerified = false;
        const backupHashes = Array.isArray(freshRow.totpBackupCodeHashes)
          ? [...freshRow.totpBackupCodeHashes]
          : [];
        const backupIdx =
          backupHashes.length > 0 ? findMatchingBackupCodeIndex(trimmedTotp, backupHashes) : -1;

        if (backupIdx !== -1) {
          backupHashes.splice(backupIdx, 1);
          totpVerified = true;
          consumedBackupHashes = backupHashes;
        } else if (plainSecret) {
          totpVerified = await verifyTotpCode(trimmedTotp, plainSecret);
        }

        if (!totpVerified) {
          const newFailCount = (freshRow.totpFailedAttempts || 0) + 1;
          const lockout =
            newFailCount >= TOTP_MAX_ATTEMPTS ? new Date(Date.now() + TOTP_LOCKOUT_MS) : undefined;
          await tx.user.update({
            where: { id: freshRow.id },
            data: {
              totpFailedAttempts: newFailCount,
              ...(lockout ? { totpLockedUntil: lockout } : {}),
            },
          });
          if (lockout) {
            return { kind: 'TOTP_LOCKED_NOW' as const };
          }
          return {
            kind: 'INVALID_TOTP' as const,
            attemptsRemaining: TOTP_MAX_ATTEMPTS - newFailCount,
          };
        }
      }

      if (
        authMode.kind !== 'invite' &&
        freshRow.role === 'learner' &&
        freshRow.emailVerified === false
      ) {
        return { kind: 'EMAIL_NOT_VERIFIED' as const };
      }

      const usedInviteFlow = authMode.kind === 'invite';
      const updatedRow = await tx.user.update({
        where: { id: freshRow.id },
        data: {
          password: hashedPassword,
          mustChangePassword: false,
          inviteToken: null,
          inviteTokenExpires: null,
          ...(usedInviteFlow
            ? {
                emailVerified: true,
                emailVerifiedAt: freshRow.emailVerifiedAt || new Date(),
              }
            : {}),
          ...(authMode.kind === 'challenge' || (isStaffWithTotp && usedInviteFlow)
            ? {
                totpFailedAttempts: 0,
                totpLockedUntil: null,
                ...(consumedBackupHashes ? { totpBackupCodeHashes: consumedBackupHashes } : {}),
              }
            : {}),
        },
      });

      if (authMode.kind === 'challenge') {
        await tx.auditLog.create({
          data: {
            actor: lockTargetId,
            actorName: freshRow.name,
            actorRole: freshRow.role,
            action: 'PASSWORD_CHANGE_CHALLENGE_CONSUMED',
            target: authMode.jti,
            targetType: 'PasswordChangeChallenge',
            details: toJsonInput({}),
          },
        });
      }

      // Revoke active prior sessions atomically inside the password update transaction
      await tx.session.updateMany({
        where: { userId: String(updatedRow.id), status: 'ACTIVE' },
        data: { status: 'REVOKED', revokedAt: new Date() },
      });

      return {
        kind: 'SUCCESS' as const,
        updatedRow,
        usedInviteFlow,
        isStaffWithTotp,
      };
    });

    if (txOutcome.kind === 'CHALLENGE_USED') {
      return res.status(401).json({
        error: 'This password-change challenge has already been used. Please sign in again.',
        code: 'PASSWORD_CHANGE_CHALLENGE_USED',
      });
    }
    if (txOutcome.kind === 'INVALID_CHALLENGE') {
      return res.status(401).json({
        error: 'Invalid password-change challenge. Please sign in again.',
        code: 'INVALID_PASSWORD_CHANGE_CHALLENGE',
      });
    }
    if (txOutcome.kind === 'USER_NOT_FOUND') {
      if (authMode.kind === 'invite') {
        loginSecurityService.recordFailedLogin(authMode.email, clientIp);
        return res
          .status(400)
          .json({ error: 'Invalid or expired set-password token / credentials.' });
      }
      return res
        .status(401)
        .json({ error: 'Invalid session or user not found.', code: 'UNAUTHORIZED' });
    }
    if (txOutcome.kind === 'INVALID_INVITE') {
      loginSecurityService.recordFailedLogin(authMode.email, clientIp);
      return res
        .status(400)
        .json({ error: 'Invalid or expired set-password token / credentials.' });
    }
    if (txOutcome.kind === 'ACCOUNT_DISABLED') {
      return res.status(403).json({
        error: 'Account has been disabled. Please contact support.',
        code: 'ACCOUNT_DISABLED',
      });
    }
    if (txOutcome.kind === 'FORBIDDEN_EMAIL') {
      loginSecurityService.recordFailedLogin(authMode.email, clientIp);
      return res.status(403).json({
        error: 'You may only update the password for your own authenticated account.',
        code: 'FORBIDDEN',
      });
    }
    if (txOutcome.kind === 'BAD_CURRENT_PASSWORD') {
      loginSecurityService.recordFailedLogin(authMode.email, clientIp);
      return res.status(401).json({ error: 'Current password is incorrect.' });
    }
    if (txOutcome.kind === 'TOTP_LOCKED') {
      return res.status(429).json({
        error: `Too many failed 2FA attempts. Account locked for ${txOutcome.waitSecs} more seconds.`,
        code: 'TOTP_LOCKED',
        retryAfterSeconds: txOutcome.waitSecs,
      });
    }
    if (txOutcome.kind === 'TOTP_REQUIRED') {
      return res.status(403).json({
        error: '2FA verification code is required before changing password.',
        code: 'TOTP_REQUIRED',
        totpRequired: true,
      });
    }
    if (txOutcome.kind === 'DECRYPT_ERROR') {
      return res.status(500).json({ error: 'Internal error reading 2FA credentials.' });
    }
    if (txOutcome.kind === 'TOTP_LOCKED_NOW') {
      loginSecurityService.recordFailedLogin(authMode.email, clientIp);
      return res.status(429).json({
        error: `Too many failed 2FA attempts. Account locked for ${TOTP_LOCKOUT_MS / 60000} minutes.`,
        code: 'TOTP_LOCKED',
        retryAfterSeconds: TOTP_LOCKOUT_MS / 1000,
      });
    }
    if (txOutcome.kind === 'INVALID_TOTP') {
      loginSecurityService.recordFailedLogin(authMode.email, clientIp);
      return res.status(401).json({
        error: 'Invalid 2FA code.',
        code: 'INVALID_TOTP',
        attemptsRemaining: txOutcome.attemptsRemaining,
      });
    }
    if (txOutcome.kind === 'EMAIL_NOT_VERIFIED') {
      return res.status(403).json({
        error: 'Please verify your email address before updating your password.',
        code: 'EMAIL_NOT_VERIFIED',
      });
    }

    // Success -> clear failure counters and issue a fresh device-bound session
    loginSecurityService.recordSuccessfulLogin(authMode.email, clientIp);
    const updatedRow = txOutcome.updatedRow;
    const dbUser = userRecordToIUser(updatedRow);
    const deviceResult = await verifyAndBindDevice(dbUser, req, res);
    if (!deviceResult.success) {
      return;
    }

    await writeAuditLog({
      actor: String(updatedRow.id),
      actorName: updatedRow.name,
      actorRole: updatedRow.role,
      action: txOutcome.usedInviteFlow ? 'INVITE_PASSWORD_ACTIVATED' : 'PASSWORD_CHANGED',
      target: String(updatedRow.id),
      targetType: 'User',
      details: {
        email: authMode.email,
        clientIp,
        authenticatedSession: Boolean(req.user),
        challengeFlow: authMode.kind === 'challenge',
        totpEnforced: txOutcome.isStaffWithTotp,
      },
    });

    const token = generateAuthToken(
      String(updatedRow.id),
      authMode.email,
      updatedRow.role,
      deviceResult.sessionId,
      deviceResult.deviceIdHash
    );
    setAuthCookie(res, token, req);

    return res.json({
      success: true,
      message: 'Password updated successfully. You may now access your dashboard.',
      token: isMobileClient(req) ? token : undefined,
    });
  } catch (err: unknown) {
    logger.error('[AuthController] setPassword error:', err);
    return res.status(500).json({ error: 'Failed to update password.' });
  }
};

// ── TOTP / 2FA Controllers ────────────────────────────────────────────────────

/** Max failed TOTP attempts before lockout */
const TOTP_MAX_ATTEMPTS = 5;
/** Lockout duration in ms (10 minutes) */
const TOTP_LOCKOUT_MS = 10 * 60 * 1000;

/**
 * POST /auth/totp/setup
 * Staff-only. Generates a TOTP secret, encrypts it, stores in pendingSetup state.
 */
export const totpSetup = async (req: AuthenticatedRequest, res: Response) => {
  const user = req.user;
  if (!user) return res.status(401).json({ error: 'Unauthorised.', code: 'UNAUTHORIZED' });
  if (user.role === 'learner') {
    return res
      .status(403)
      .json({ error: '2FA is not available for learner accounts.', code: 'FORBIDDEN' });
  }
  if (user.totp?.enabled) {
    return res.status(400).json({ error: '2FA is already enabled on this account.' });
  }
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  try {
    const secret = generateTotpSecret();
    const encryptedSecret = encryptSecret(secret);
    const otpauthUri = generateOtpauthUri(secret, user.email);
    const qrCodeDataUrl = await generateQrCodeDataUrl(otpauthUri);

    await prisma.user.update({
      where: { id: String(user.id || user._id) },
      data: {
        totpEncryptedSecret: encryptedSecret,
        totpPendingSetup: true,
        totpEnabled: false,
      },
    });

    return res.json({
      qrCode: qrCodeDataUrl,
      manualEntryKey: secret,
      message:
        'Scan the QR code with your authenticator app, then call /auth/totp/verify-setup with the first code to activate 2FA.',
    });
  } catch (err) {
    console.error('[TOTP Setup Error]', err);
    return res.status(500).json({ error: 'Failed to initialise 2FA setup.' });
  }
};

/**
 * POST /auth/totp/verify-setup  { code: "123456" }
 * Staff-only. Verifies the first TOTP code, activates 2FA, and returns one-time backup codes.
 */
export const totpVerifySetup = async (req: AuthenticatedRequest, res: Response) => {
  const user = req.user;
  if (!user) return res.status(401).json({ error: 'Unauthorised.', code: 'UNAUTHORIZED' });
  if (user.role === 'learner') {
    return res
      .status(403)
      .json({ error: '2FA is not available for learner accounts.', code: 'FORBIDDEN' });
  }
  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const userId = String(user.id || user._id);
  const dbRow = await prisma.user.findUnique({ where: { id: userId } });

  if (!dbRow?.totpEncryptedSecret || !dbRow.totpPendingSetup) {
    return res
      .status(400)
      .json({ error: 'No pending 2FA setup found. Call /auth/totp/setup first.' });
  }

  const { code } = req.body;
  if (!code || typeof code !== 'string') {
    return res.status(400).json({ error: 'Authenticator code is required.' });
  }

  let plainSecret: string;
  try {
    plainSecret = decryptSecret(dbRow.totpEncryptedSecret);
  } catch {
    return res.status(500).json({ error: 'Failed to read 2FA setup data. Please restart setup.' });
  }

  if (!(await verifyTotpCode(code, plainSecret))) {
    return res.status(400).json({ error: 'Invalid authenticator code. Please try again.' });
  }

  const plainCodes = generateBackupCodes();
  const hashes = plainCodes.map(hashBackupCode);

  await prisma.user.update({
    where: { id: userId },
    data: {
      totpEnabled: true,
      totpPendingSetup: false,
      totpBackupCodeHashes: hashes,
      totpFailedAttempts: 0,
      totpLockedUntil: null,
    },
  });

  return res.json({
    success: true,
    message: '2FA has been successfully activated.',
    backupCodes: plainCodes,
  });
};

/**
 * POST /auth/totp/verify  { totpChallengeToken, code, userId? }
 * Second-step login verification for staff accounts.
 * Requires a valid, single-use, short-lived signed `totp_login` challenge token.
 */
export const totpVerifyLogin = async (req: Request, res: Response) => {
  const { totpChallengeToken, challengeToken, userId, code } = req.body || {};
  const rawChallengeToken = totpChallengeToken ?? challengeToken;

  if (typeof rawChallengeToken !== 'string' || !rawChallengeToken.trim()) {
    return res.status(401).json({
      error: '2FA login challenge token is required. Please sign in again.',
      code: 'TOTP_CHALLENGE_REQUIRED',
    });
  }

  if (!code || typeof code !== 'string' || !code.trim()) {
    return res.status(400).json({ error: 'Valid code is required.' });
  }

  const challengeCheck = verifyTotpLoginChallengeToken(rawChallengeToken);
  if (!challengeCheck.valid) {
    return res.status(401).json({
      error: challengeCheck.error,
      code: challengeCheck.code,
    });
  }

  const targetUserId = challengeCheck.payload.userId.trim();
  if (!isValidId(targetUserId)) {
    return res.status(401).json({
      error: 'Invalid 2FA login challenge. Please sign in again.',
      code: 'INVALID_TOTP_CHALLENGE',
    });
  }

  if (userId !== undefined && userId !== null && String(userId).trim() !== '') {
    if (typeof userId !== 'string' || userId.trim() !== targetUserId) {
      return res.status(401).json({
        error: '2FA login challenge does not match the requested account.',
        code: 'INVALID_TOTP_CHALLENGE',
      });
    }
  }

  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const challengeJti = challengeCheck.payload.jti;
  if (isTotpLoginChallengeConsumedInMemory(challengeJti)) {
    return res.status(401).json({
      error: 'This 2FA login challenge has already been used. Please sign in again.',
      code: 'TOTP_CHALLENGE_USED',
    });
  }

  const trimmedCode = code.trim();

  const txOutcome = await prisma.$transaction(async (tx) => {
    if (typeof (tx as any).$executeRaw === 'function') {
      await tx.$executeRaw`SELECT id FROM "users" WHERE id = ${targetUserId} FOR UPDATE`;
    }

    if (isTotpLoginChallengeConsumedInMemory(challengeJti)) {
      return { kind: 'CHALLENGE_USED' as const };
    }

    if (typeof (tx as any).auditLog?.findFirst === 'function') {
      const usedInDb = await (tx as any).auditLog.findFirst({
        where: {
          actor: targetUserId,
          action: 'TOTP_LOGIN_CHALLENGE_CONSUMED',
          target: challengeJti,
        },
      });
      if (usedInDb) {
        return { kind: 'CHALLENGE_USED' as const };
      }
    }

    const dbRow = await tx.user.findUnique({ where: { id: targetUserId } });
    if (!dbRow) {
      return { kind: 'NOT_FOUND' as const };
    }

    if (dbRow.isActive === false) {
      return { kind: 'ACCOUNT_DISABLED' as const };
    }

    const mappedUser = userRecordToIUser(dbRow);
    if (mappedUser.role !== 'evaluator' && mappedUser.role !== 'admin') {
      return { kind: 'FORBIDDEN_ROLE' as const };
    }

    if (!dbRow.totpEnabled || !dbRow.totpEncryptedSecret) {
      return { kind: 'TOTP_NOT_ENABLED' as const };
    }

    // Rate-limit / lockout check
    if (dbRow.totpLockedUntil && dbRow.totpLockedUntil > new Date()) {
      const waitSecs = Math.ceil((dbRow.totpLockedUntil.getTime() - Date.now()) / 1000);
      return { kind: 'LOCKED' as const, waitSecs };
    }

    let plainSecret: string;
    try {
      plainSecret = decryptSecret(dbRow.totpEncryptedSecret);
    } catch {
      return { kind: 'DECRYPT_ERROR' as const };
    }

    let verified = false;
    let usedBackupCode = false;

    const backupHashes = Array.isArray(dbRow.totpBackupCodeHashes)
      ? [...dbRow.totpBackupCodeHashes]
      : [];
    const backupIdx =
      backupHashes.length > 0 ? findMatchingBackupCodeIndex(trimmedCode, backupHashes) : -1;

    if (backupIdx !== -1) {
      backupHashes.splice(backupIdx, 1);
      verified = true;
      usedBackupCode = true;
    } else if (plainSecret) {
      verified = await verifyTotpCode(trimmedCode, plainSecret);
    }

    if (!verified) {
      const newFailCount = (dbRow.totpFailedAttempts || 0) + 1;
      const lockout =
        newFailCount >= TOTP_MAX_ATTEMPTS ? new Date(Date.now() + TOTP_LOCKOUT_MS) : undefined;

      await tx.user.update({
        where: { id: targetUserId },
        data: {
          totpFailedAttempts: newFailCount,
          ...(lockout ? { totpLockedUntil: lockout } : {}),
        },
      });

      if (lockout) {
        return { kind: 'LOCKED_NOW' as const };
      }
      return { kind: 'INVALID_CODE' as const, attemptsRemaining: TOTP_MAX_ATTEMPTS - newFailCount };
    }

    const updatedRow = await tx.user.update({
      where: { id: targetUserId },
      data: {
        totpFailedAttempts: 0,
        totpLockedUntil: null,
        ...(usedBackupCode ? { totpBackupCodeHashes: backupHashes } : {}),
      },
    });

    if (typeof (tx as any).auditLog?.create === 'function') {
      await (tx as any).auditLog.create({
        data: {
          actor: targetUserId,
          actorName: dbRow.name,
          actorRole: dbRow.role,
          action: 'TOTP_LOGIN_CHALLENGE_CONSUMED',
          target: challengeJti,
          targetType: 'TotpChallenge',
          details: toJsonInput({ usedBackupCode }),
        },
      });
    }

    return {
      kind: 'VERIFIED' as const,
      updatedRow,
      usedBackupCode,
      remainingBackupCodes: backupHashes.length,
    };
  });

  if (txOutcome.kind === 'CHALLENGE_USED') {
    markTotpLoginChallengeConsumedInMemory(challengeJti, challengeCheck.payload.exp);
    return res.status(401).json({
      error: 'This 2FA login challenge has already been used. Please sign in again.',
      code: 'TOTP_CHALLENGE_USED',
    });
  }
  if (txOutcome.kind === 'NOT_FOUND') {
    return res
      .status(401)
      .json({ error: 'Invalid session or user not found.', code: 'UNAUTHORIZED' });
  }
  if (txOutcome.kind === 'ACCOUNT_DISABLED') {
    return res.status(403).json({
      error: 'Account has been disabled. Please contact support.',
      code: 'ACCOUNT_DISABLED',
    });
  }
  if (txOutcome.kind === 'FORBIDDEN_ROLE') {
    return res.status(403).json({
      error: 'Access denied for this account role.',
      code: 'FORBIDDEN',
    });
  }
  if (txOutcome.kind === 'TOTP_NOT_ENABLED') {
    return res.status(400).json({ error: '2FA is not enabled for this account.' });
  }
  if (txOutcome.kind === 'LOCKED') {
    return res.status(429).json({
      error: `Too many failed attempts. Account locked for ${txOutcome.waitSecs} more seconds.`,
      code: 'TOTP_LOCKED',
      retryAfterSeconds: txOutcome.waitSecs,
    });
  }
  if (txOutcome.kind === 'DECRYPT_ERROR') {
    return res.status(500).json({ error: 'Internal error reading 2FA credentials.' });
  }
  if (txOutcome.kind === 'LOCKED_NOW') {
    return res.status(429).json({
      error: `Too many failed attempts. Account locked for ${TOTP_LOCKOUT_MS / 60000} minutes.`,
      code: 'TOTP_LOCKED',
      retryAfterSeconds: TOTP_LOCKOUT_MS / 1000,
    });
  }
  if (txOutcome.kind === 'INVALID_CODE') {
    return res.status(401).json({
      error: 'Invalid 2FA code.',
      code: 'INVALID_TOTP',
      attemptsRemaining: txOutcome.attemptsRemaining,
    });
  }

  // Record in-memory replay guard after DB transaction succeeds
  markTotpLoginChallengeConsumedInMemory(challengeJti, challengeCheck.payload.exp);

  const dbUser = userRecordToIUser(txOutcome.updatedRow);
  if (dbUser.isActive === false) {
    return res.status(403).json({
      error: 'Account has been disabled. Please contact support.',
      code: 'ACCOUNT_DISABLED',
    });
  }

  if (dbUser.mustChangePassword === true) {
    const pwChallenge = issuePasswordChangeChallenge(String(dbUser.id), dbUser.email, {
      totpVerified: true,
    });
    return res.status(200).json({
      mustChangePassword: true,
      passwordChangeRequired: true,
      passwordChangeChallengeToken: pwChallenge.token,
      expiresInSeconds: pwChallenge.expiresInSeconds,
      userId: String(dbUser.id),
      role: dbUser.role,
      ...(txOutcome.usedBackupCode
        ? {
            warning: `Backup code used. ${txOutcome.remainingBackupCodes} backup code(s) remaining.`,
          }
        : {}),
    });
  }

  // Strict One Account – One Device Binding & Verification on 2FA completion
  const deviceResult = await verifyAndBindDevice(dbUser, req, res);
  if (!deviceResult.success) {
    return;
  }

  const token = generateAuthToken(
    String(dbUser.id),
    dbUser.email,
    dbUser.role,
    deviceResult.sessionId,
    deviceResult.deviceIdHash
  );
  const mobile = isMobileClient(req);
  setAuthCookie(res, token, req);
  await auditLoginSuccess(req, dbUser);
  const userState = formatUserState(dbUser);

  return res.json({
    ...(mobile ? { token } : {}),
    user: userState.profile,
    state: userState,
    ...(txOutcome.usedBackupCode
      ? {
          warning: `Backup code used. ${txOutcome.remainingBackupCodes} backup code(s) remaining.`,
        }
      : {}),
  });
};

/**
 * Irreversibly deletes user account, purging personal data, profile, and submissions content,
 * anonymizing ledger entries (preserving non-personal transaction records for balance reconciliation),
 * and logging the deletion in the audit log without any personal data.
 */
export const deleteAccount = async (req: AuthenticatedRequest, res: Response) => {
  const user = req.user;
  if (!user) {
    return res.status(401).json({
      error: 'Invalid or expired session. Please sign in again.',
      code: 'UNAUTHORIZED',
    });
  }

  const { confirmation } = req.body || {};
  if (confirmation !== 'DELETE') {
    return res.status(400).json({
      error: 'Confirmation failed. You must type the word DELETE to confirm account deletion.',
      code: 'CONFIRMATION_REQUIRED',
    });
  }

  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  const userId = String(user.id || user._id);
  const userEmail = (user.email || req.userEmail || '').toLowerCase().trim();
  const userRole = user.role || 'learner';

  try {
    // 1. Irreversibly anonymise CreditLedger entries
    await creditsLedgerService.anonymizeUserLedger(userId);

    // 2. Purge sessions, student academic profile, submissions, and User record in PostgreSQL
    await prisma.session.deleteMany({
      where: { userId },
    });

    await prisma.studentProfile.deleteMany({
      where: { userId },
    });

    await prisma.submission.deleteMany({
      where: {
        OR: [{ learnerId: userId }, ...(userEmail ? [{ learnerEmail: userEmail }] : [])],
      },
    });

    if (isValidId(userId)) {
      await prisma.user.deleteMany({ where: { id: userId } });
    }
    if (userEmail) {
      await prisma.user.deleteMany({ where: { email: userEmail } });
    }

    // 3. Log deletion in AuditLog WITHOUT ANY PERSONAL DATA
    await writeAuditLog({
      actor: 'ANONYMIZED_USER',
      actorRole: userRole,
      action: 'ACCOUNT_DELETION',
      target: 'SELF',
      targetType: 'User',
      details: {
        status: 'COMPLETED',
        retentionNote:
          'Personal data permanently purged; financial credit ledger anonymised for compliance.',
      },
    });

    // 4. Clear auth and csrf cookies
    res.clearCookie('aiims_token', {
      httpOnly: true,
      secure: config.nodeEnv === 'production',
      sameSite: 'lax',
      path: '/',
    });
    res.clearCookie('aiims_csrf', {
      httpOnly: false,
      secure: config.nodeEnv === 'production',
      sameSite: 'lax',
      path: '/',
    });

    return res.status(200).json({
      success: true,
      message: 'Your account and all associated personal data have been permanently deleted.',
    });
  } catch (error: any) {
    console.error('Account deletion failed:', error);
    return res.status(500).json({
      error: 'Failed to process account deletion. Please contact support.',
      code: 'SERVER_ERROR',
    });
  }
};

/**
 * POST /auth/email-available
 * Lets registration flag an email that already has an account on step 1, instead of after the
 * whole form is filled. Body is validated by emailAvailabilitySchema.
 */
export const checkEmailAvailability = async (req: Request, res: Response) => {
  if (!isDatabaseConnected()) {
    return res.status(503).json({ error: 'Service temporarily unavailable.' });
  }
  try {
    const email = String(req.body.email);
    const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    return res.json({
      success: true,
      available: !existing,
      ...(existing ? { error: 'An account with this email already exists. Please sign in.' } : {}),
    });
  } catch (err) {
    logger.error('[AuthController] email availability check failed:', err);
    return res.status(500).json({ error: 'Could not check this email right now.' });
  }
};

/**
 * Public configuration endpoint for clients (support email, feature flags, etc.)
 */
export const getPublicConfig = (_req: Request, res: Response) => {
  return res.json({
    supportEmail: config.supportEmail,
    entrepreneurModeEnabled: config.entrepreneurModeEnabled,
    emailOtpEnabled: config.emailOtpEnabled,
    registrationEmailOtpEnabled: isRegistrationEmailOtpRequired(),
    loginEmailOtpEnabled: false,
  });
};

/**
 * Verifies a 6-digit Email OTP and completes authentication by binding device
 * and issuing JWT auth cookies / session tokens.
 */
export const verifyEmailOtp = async (req: Request, res: Response) => {
  const { challengeId, otp } = req.body;

  if (!challengeId || typeof challengeId !== 'string') {
    return res.status(400).json({
      error: 'Invalid or missing challenge ID. Please sign in again.',
      code: 'INVALID_INPUT',
    });
  }

  if (!otp || typeof otp !== 'string' || !/^\d{6}$/.test(otp.trim())) {
    return res.status(400).json({
      error: 'Please enter a valid 6-digit verification code.',
      code: 'INVALID_INPUT',
    });
  }

  const verification = await emailOtpService.verifyPersistentOtp(challengeId, otp.trim());

  if (!verification.success) {
    if (verification.reason === 'EXPIRED') {
      return res.status(400).json({
        error: 'Verification code has expired. Please request a new code.',
        code: 'OTP_EXPIRED',
      });
    }
    if (verification.reason === 'MAX_ATTEMPTS') {
      return res.status(429).json({
        error:
          'Too many incorrect attempts. Please sign in or register again to request a new verification code.',
        code: 'OTP_MAX_ATTEMPTS',
      });
    }
    if (verification.reason === 'NOT_FOUND') {
      return res.status(400).json({
        error:
          'Verification session has expired or is invalid. Please request a new verification code.',
        code: 'OTP_INVALID',
      });
    }
    return res.status(400).json({
      error: `Incorrect verification code. ${verification.attemptsRemaining} attempt(s) remaining.`,
      code: 'OTP_INCORRECT',
      attemptsRemaining: verification.attemptsRemaining,
    });
  }

  // OTP verified successfully: mark email verified, grant initial credits idempotently, and issue authenticated session
  const userId = verification.userId!;

  if (!isDatabaseConnected()) {
    return res.status(503).json({
      error: 'Database service unavailable. PostgreSQL connection is required.',
      code: 'DATABASE_UNAVAILABLE',
    });
  }

  try {
    const row = await prisma.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({ where: { id: userId } });
      if (!existing) {
        return null;
      }
      if (existing.isActive === false) {
        return existing;
      }

      if (existing.emailVerified === false) {
        await tx.user.update({
          where: { id: existing.id },
          data: {
            emailVerified: true,
            emailVerifiedAt: existing.emailVerifiedAt || new Date(),
          },
        });
      }

      if (existing.role === 'learner' && STARTING_CREDITS > 0) {
        const welcomeGrant = await creditsLedgerService.grantInitialStudentCreditsWithClient(
          tx,
          existing.id,
          STARTING_CREDITS
        );
        if (!welcomeGrant.success && !welcomeGrant.duplicate) {
          throw new Error(welcomeGrant.error || 'Failed to record initial credit allocation.');
        }
      }

      return tx.user.findUnique({ where: { id: existing.id } });
    });

    if (!row) {
      return res.status(404).json({ error: 'User account not found.' });
    }

    if (row.isActive === false) {
      return res.status(403).json({
        error: 'Account has been disabled. Please contact support.',
        code: 'ACCOUNT_DISABLED',
      });
    }

    const dbUser = userRecordToIUser(row);

    if ((dbUser.role === 'evaluator' || dbUser.role === 'admin') && dbUser.totp?.enabled) {
      const challenge = issueTotpLoginChallenge(String(dbUser.id));
      return res.status(200).json({
        totpRequired: true,
        totpChallengeToken: challenge.token,
        expiresInSeconds: challenge.expiresInSeconds,
        userId: String(dbUser.id),
        role: dbUser.role,
      });
    }

    if (dbUser.mustChangePassword === true) {
      const pwChallenge = issuePasswordChangeChallenge(String(dbUser.id), dbUser.email, {
        totpVerified: false,
      });
      return res.status(200).json({
        mustChangePassword: true,
        passwordChangeRequired: true,
        passwordChangeChallengeToken: pwChallenge.token,
        expiresInSeconds: pwChallenge.expiresInSeconds,
        userId: String(dbUser.id),
        role: dbUser.role,
      });
    }

    const mobile = isMobileClient(req);

    const deviceResult = await verifyAndBindDevice(dbUser, req, res);
    if (!deviceResult.success) {
      return;
    }

    const token = generateAuthToken(
      String(dbUser.id),
      dbUser.email,
      dbUser.role,
      deviceResult.sessionId,
      deviceResult.deviceIdHash
    );
    setAuthCookie(res, token, req);
    await auditLoginSuccess(req, dbUser);
    const userState = formatUserState(dbUser);
    let academicProfile: any = undefined;
    let entrepreneurProfile: any = undefined;
    try {
      const uid = String(dbUser.id);
      if (dbUser.track === 'Entrepreneur' && config.entrepreneurModeEnabled) {
        const ep = await prisma.entrepreneurProfile.findUnique({ where: { userId: uid } });
        if (ep) entrepreneurProfile = ep;
      } else {
        const sp = await prisma.studentProfile.findUnique({ where: { userId: uid } });
        if (sp) academicProfile = sp;
      }
    } catch {}

    return res.json({
      ...(mobile ? { token } : {}),
      user: {
        ...userState.profile,
        track: config.entrepreneurModeEnabled ? dbUser.track : 'Student',
      },
      state: {
        ...userState,
        ...(academicProfile ? { academicProfile } : {}),
        ...(entrepreneurProfile ? { entrepreneurProfile } : {}),
      },
    });
  } catch (err: unknown) {
    logger.error('[AuthController] verifyEmailOtp error:', err);
    return res.status(500).json({ error: 'Authentication failed due to a database error.' });
  }
};

/**
 * Resends an Email OTP challenge enforcing 60s cooldown and invalidating the previous OTP.
 */
export const resendEmailOtp = async (req: Request, res: Response) => {
  const { challengeId } = req.body;

  if (!challengeId || typeof challengeId !== 'string') {
    return res.status(400).json({
      error: 'Invalid or missing challenge ID. Please sign in again.',
      code: 'INVALID_INPUT',
    });
  }

  const resendResult = await emailOtpService.resendPersistentOtp(challengeId);

  if (!resendResult.success) {
    if (resendResult.reason === 'RESEND_LIMIT') {
      return res.status(429).json({
        error:
          'Maximum verification resend limit reached for this session. Please restart sign-in or registration.',
        code: 'OTP_RESEND_LIMIT',
      });
    }
    if (resendResult.reason === 'COOLDOWN') {
      res.setHeader('Retry-After', resendResult.retryAfterSeconds || 60);
      return res.status(429).json({
        error: `Please wait ${resendResult.retryAfterSeconds} second(s) before requesting a new verification code.`,
        code: 'RESEND_COOLDOWN',
        retryAfterSeconds: resendResult.retryAfterSeconds,
      });
    }
    return res.status(400).json({
      error: 'Verification session has expired or is invalid. Please sign in again.',
      code: 'OTP_EXPIRED',
    });
  }

  if (!isEmailConfigured()) {
    if (isDevConsoleOtpAllowed()) {
      logger.info(
        `[DEV AUTH] Resend Email OTP for ${resendResult.email}: ${resendResult.plainOtp}`
      );
      console.log(
        `\n========================================\n[DEV AUTH] Resend Email OTP for ${resendResult.email}: ${resendResult.plainOtp}\n========================================\n`
      );
      return res.status(200).json({
        success: true,
        message: 'A new 6-digit verification code has been generated (dev mode).',
        expiresInSeconds: 300,
        resendCooldownSeconds: 60,
      });
    }

    return res.status(503).json({
      error: 'Email delivery service is currently not configured on this server.',
      code: 'EMAIL_SERVICE_UNCONFIGURED',
    });
  }

  try {
    await sendOtpEmail(resendResult.email!, resendResult.plainOtp!);
  } catch (err: unknown) {
    return res.status(500).json({
      error: 'Failed to resend verification email. Please try again.',
      code: 'EMAIL_DELIVERY_FAILED',
    });
  }

  return res.status(200).json({
    success: true,
    message: 'A new 6-digit verification code has been sent to your email address.',
    expiresInSeconds: 300,
    resendCooldownSeconds: 60,
  });
};
