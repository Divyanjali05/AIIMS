import { Router } from 'express';
import { authenticateStudent, requireAuth, requireRole } from '../middleware/auth.middleware';
import {
  authRateLimiter,
  loginRateLimiter,
  registrationRateLimiter,
  emailAvailabilityRateLimiter,
  emailAddressCheckRateLimiter,
  otpVerifyRateLimiter,
  otpResendRateLimiter,
  accountDeletionRateLimiter,
  totpRateLimiter,
  generalApiRateLimiter,
} from '../middleware/rateLimit.middleware';
import { validateBody } from '../middleware/validate.middleware';
import {
  loginSchema,
  registerSchema,
  emailAvailabilitySchema,
  updateProfileSchema,
  deleteAccountSchema,
} from '../schemas/auth.schema';
import {
  login,
  register,
  getProfile,
  getMe,
  logout,
  updateProfile,
  setPassword,
  totpSetup,
  totpVerifySetup,
  totpVerifyLogin,
  deleteAccount,
  getPublicConfig,
  verifyEmailOtp,
  resendEmailOtp,
  checkEmailAvailability,
} from '../controllers/auth.controller';

const router = Router();

// Public app configuration endpoint (support contact, etc.)
router.get('/config/public', getPublicConfig);

router.post('/auth/login', loginRateLimiter, validateBody(loginSchema), login);
router.post('/auth/register', registrationRateLimiter, validateBody(registerSchema), register);
router.post(
  '/auth/email-available',
  emailAvailabilityRateLimiter,
  emailAddressCheckRateLimiter,
  validateBody(emailAvailabilitySchema),
  checkEmailAvailability
);
router.post('/auth/otp/verify', otpVerifyRateLimiter, verifyEmailOtp);
router.post('/auth/otp/resend', otpResendRateLimiter, resendEmailOtp);
router.post('/auth/logout', authenticateStudent, logout);
router.post('/auth/set-password', authRateLimiter, setPassword);

// In-app account deletion: permanently purges personal data with "DELETE" confirmation
router.delete(
  '/auth/account',
  accountDeletionRateLimiter,
  authenticateStudent,
  requireAuth,
  validateBody(deleteAccountSchema),
  deleteAccount
);
router.post(
  '/auth/delete-account',
  accountDeletionRateLimiter,
  authenticateStudent,
  requireAuth,
  validateBody(deleteAccountSchema),
  deleteAccount
);

// "Who am I" — lightweight session-restore endpoint used by the frontend on page load
router.get('/auth/me', authenticateStudent, requireAuth, getMe);

router.get('/users/profile', requireAuth, getProfile);
router.put('/users/profile', requireAuth, validateBody(updateProfileSchema), updateProfile);

// ── TOTP 2FA endpoints ────────────────────────────────────────────────────────
// Setup: authenticated staff only
router.post(
  '/auth/totp/setup',
  totpRateLimiter,
  authenticateStudent,
  requireAuth,
  requireRole('evaluator', 'admin'),
  totpSetup
);
router.post(
  '/auth/totp/verify-setup',
  totpRateLimiter,
  authenticateStudent,
  requireAuth,
  requireRole('evaluator', 'admin'),
  totpVerifySetup
);
// Second-step login: unauthenticated (uses userId from first-factor response), rate-limited
router.post('/auth/totp/verify', totpRateLimiter, totpVerifyLogin);

export default router;
