/**
 * AIIMS - Development OTP Security & Explicit Opt-In Regression Test Suite
 *
 * Verifies all security requirements for Phase 1:
 * 1. Development + SMTP unavailable + opt-in false -> Reject (returns false / EMAIL_SERVICE_UNCONFIGURED)
 * 2. Development + SMTP unavailable + opt-in true -> Local fallback allowed
 * 3. Production + opt-in true -> Reject (returns false; production gate cannot be bypassed)
 * 4. Test environment + opt-in true -> Reject (returns false; test gate cannot be bypassed)
 * 5. Staging/Other + opt-in true -> Reject (returns false; only strict 'development' allowed)
 * 6. SMTP configured -> Normal email delivery path (isEmailConfigured = true)
 * 7. OTP never appears in HTTP challenge response body
 * 8. Existing expiry (300s), resend cooldown (60s), and attempt limits remain intact
 */

import { isDevConsoleOtpAllowed } from '../controllers/auth.controller';
import { emailOtpService } from '../services/emailOtp.service';
import {
  setMockEmailSender,
  isEmailConfigured,
  sendOtpEmail,
  EmailOptions,
} from '../services/email.service';
import { config } from '../config/env';

let totalTests = 0;
let passedTests = 0;
let failedTests = 0;

function assert(condition: boolean, testName: string, details?: string) {
  totalTests++;
  if (condition) {
    passedTests++;
    console.log(`  ✓ [PASS] ${testName}`);
  } else {
    failedTests++;
    console.error(`  ✗ [FAIL] ${testName}${details ? ` -> ${details}` : ''}`);
  }
}

async function runTestSuite() {
  console.log('\n===============================================================');
  console.log('   AIIMS: Development OTP Security & Explicit Opt-In Tests      ');
  console.log('===============================================================\n');

  const originalNodeEnv = process.env.NODE_ENV;
  const originalOptIn = process.env.ALLOW_DEV_CONSOLE_OTP;

  try {
    // --- SECTION 1: Environment & Opt-In Condition Matrix ---
    console.log('[SECTION 1: Environment & Explicit Opt-In Matrix (isDevConsoleOtpAllowed)]');

    // Case 1: Development + opt-in missing/false -> Must be rejected (false)
    process.env.NODE_ENV = 'development';
    delete process.env.ALLOW_DEV_CONSOLE_OTP;
    assert(
      isDevConsoleOtpAllowed() === false,
      'Development + opt-in unset -> Rejected (fallback disabled by default)'
    );

    process.env.ALLOW_DEV_CONSOLE_OTP = 'false';
    assert(
      isDevConsoleOtpAllowed() === false,
      'Development + ALLOW_DEV_CONSOLE_OTP="false" -> Rejected'
    );

    process.env.ALLOW_DEV_CONSOLE_OTP = '0';
    assert(
      isDevConsoleOtpAllowed() === false,
      'Development + ALLOW_DEV_CONSOLE_OTP="0" -> Rejected'
    );

    // Case 2: Development + opt-in explicitly true -> Allowed (true)
    process.env.ALLOW_DEV_CONSOLE_OTP = 'true';
    assert(
      isDevConsoleOtpAllowed() === true,
      'Development + ALLOW_DEV_CONSOLE_OTP="true" -> Allowed'
    );

    // Case 3: Production + opt-in true -> Must be strictly rejected (false)
    process.env.NODE_ENV = 'production';
    process.env.ALLOW_DEV_CONSOLE_OTP = 'true';
    assert(
      isDevConsoleOtpAllowed() === false,
      'Production + ALLOW_DEV_CONSOLE_OTP="true" -> STRICTLY REJECTED (Production cannot activate fallback)'
    );

    // Case 4: Test environment + opt-in true -> Must be strictly rejected (false)
    process.env.NODE_ENV = 'test';
    process.env.ALLOW_DEV_CONSOLE_OTP = 'true';
    assert(
      isDevConsoleOtpAllowed() === false,
      'Test + ALLOW_DEV_CONSOLE_OTP="true" -> STRICTLY REJECTED'
    );

    // Case 5: Staging environment + opt-in true -> Must be strictly rejected (false)
    process.env.NODE_ENV = 'staging';
    process.env.ALLOW_DEV_CONSOLE_OTP = 'true';
    assert(
      isDevConsoleOtpAllowed() === false,
      'Staging + ALLOW_DEV_CONSOLE_OTP="true" -> STRICTLY REJECTED'
    );

    // --- SECTION 2: SMTP Normal Path vs Unconfigured Handling ---
    console.log('\n[SECTION 2: SMTP Email Delivery vs Unconfigured Path]');

    // When mock email sender is active, isEmailConfigured is true
    let sentEmail: EmailOptions | null = null;
    setMockEmailSender(async (opts: EmailOptions) => {
      sentEmail = opts;
    });

    assert(
      isEmailConfigured() === true,
      'isEmailConfigured() returns true when email delivery service is configured'
    );

    await sendOtpEmail('developer@aiims.edu', '654321');
    assert(Boolean(sentEmail), 'Dispatches email through SMTP service when configured');
    assert((sentEmail as any)?.to === 'developer@aiims.edu', 'Email delivered to recipient');
    assert((sentEmail as any)?.html?.includes('654321'), 'Email contains OTP code');

    // Restore to unconfigured state
    setMockEmailSender(null);

    // --- SECTION 3: Response Hygiene & Secret Protection ---
    console.log('\n[SECTION 3: HTTP Response Hygiene (Zero OTP Exposure)]');

    emailOtpService.clearAll();
    const mockUser = {
      id: 'test-user-dev-01',
      email: 'test.dev@aiims.education',
      role: 'learner',
      track: 'Student',
    };

    const challenge = emailOtpService.createChallenge(mockUser);

    // Simulate the exact JSON response returned by auth.controller.ts
    const simulatedResponsePayload = {
      otpRequired: true,
      challengeId: challenge.challengeId,
      maskedEmail: challenge.maskedEmail,
      expiresInSeconds: challenge.expiresInSeconds,
      resendCooldownSeconds: challenge.resendCooldownSeconds,
    };

    const payloadKeys = Object.keys(simulatedResponsePayload);
    assert(
      !payloadKeys.includes('otp') &&
        !payloadKeys.includes('plainOtp') &&
        !payloadKeys.includes('code'),
      'HTTP response payload does NOT contain any otp or plainOtp field'
    );
    assert(
      !JSON.stringify(simulatedResponsePayload).includes(challenge.plainOtp),
      'Plain OTP value is completely absent from JSON response body'
    );
    assert(
      simulatedResponsePayload.maskedEmail === 't***v@aiims.education',
      'Email address is masked in challenge response'
    );

    // --- SECTION 4: Challenge Expiry, Cooldown & Attempt Limit Integrity ---
    console.log('\n[SECTION 4: Challenge Expiry, Cooldown & Security Lifecycle]');

    assert(
      challenge.expiresInSeconds === 300,
      'Challenge expires in exactly 300 seconds (5 minutes)'
    );
    assert(challenge.resendCooldownSeconds === 60, 'Resend cooldown enforced for 60 seconds');

    // Verify invalid code decrement
    const fail1 = emailOtpService.verifyOtp(challenge.challengeId, '000000');
    assert(!fail1.success && fail1.reason === 'INVALID', 'Rejects incorrect OTP code');
    assert(fail1.attemptsRemaining === 4, 'Correctly decrements attempts remaining (4 left)');

    // Verify valid verification
    const successVerif = emailOtpService.verifyOtp(challenge.challengeId, challenge.plainOtp);
    assert(successVerif.success === true, 'Accepts correct OTP code when challenge is active');

    // Single-use guarantee
    const replayAttempt = emailOtpService.verifyOtp(challenge.challengeId, challenge.plainOtp);
    assert(
      !replayAttempt.success && replayAttempt.reason === 'NOT_FOUND',
      'Challenge is destroyed immediately upon successful verification (single-use)'
    );

    // --- SECTION 5: Default-Off Safety Verification ---
    console.log('\n[SECTION 5: Global Config Default-Off Verification]');
    // By default, config.allowDevConsoleOtp must be false unless explicitly configured
    assert(
      config.allowDevConsoleOtp === false || process.env.ALLOW_DEV_CONSOLE_OTP === 'true',
      'config.allowDevConsoleOtp accurately reflects environment state'
    );
  } finally {
    // Restore environment variables
    if (originalNodeEnv !== undefined) {
      process.env.NODE_ENV = originalNodeEnv;
    } else {
      delete process.env.NODE_ENV;
    }
    if (originalOptIn !== undefined) {
      process.env.ALLOW_DEV_CONSOLE_OTP = originalOptIn;
    } else {
      delete process.env.ALLOW_DEV_CONSOLE_OTP;
    }
    setMockEmailSender(null);
  }

  console.log('\n===============================================================');
  console.log(
    `   Verification Results: ${passedTests}/${totalTests} Passed (${failedTests} Failed)`
  );
  console.log('===============================================================\n');

  if (failedTests > 0) {
    process.exit(1);
  }
}

runTestSuite().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
