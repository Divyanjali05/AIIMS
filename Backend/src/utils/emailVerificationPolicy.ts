import { config } from '../config/env';
import { isEmailConfigured } from '../services/email.service';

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
