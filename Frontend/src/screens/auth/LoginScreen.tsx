import React, { useState, useEffect, useLayoutEffect, useCallback } from 'react';
import {
  Eye,
  EyeOff,
  AlertCircle,
  ArrowLeft,
  Sun,
  Moon,
  Loader2,
  ShieldCheck,
  Mail,
  CheckCircle2,
  Clock,
  Lock,
} from 'lucide-react';
import { useLearner } from '../../context/LearnerContext';
import { useTheme } from '../../context/ThemeContext';
import { AppLink } from '../../components/common/AppLink';
import { AiimsLogo } from '../../components/common/AiimsLogo';
import { RegisterScreen } from './RegisterScreen';
import { PublicHeroScreen } from '../home/PublicHeroScreen';
import { SUPPORT_EMAIL, ENTREPRENEUR_MODE_ENABLED } from '../../config/appConfig';
import { calculatePasswordStrength, isCommonPassword } from '../../utils/passwordSecurity';
import { usePageTitle } from '../../utils/pageTitle';
import { getEmailError } from '../../utils/formValidation';

// Same look as the registration form's inline field messages
const loginFieldErrorStyle: React.CSSProperties = {
  margin: '4px 0 0 0',
  fontSize: '12px',
  fontWeight: 600,
  // Theme token: dark red on light screens, light rose on dark screens (contrast above 4.5:1)
  color: 'var(--aiims-card-rose-text, #9f1239)',
  lineHeight: 1.4,
};

interface LoginScreenProps {
  onSuccess?: (role?: string) => void;
  initialMode?: 'home' | 'login' | 'register';
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ onSuccess, initialMode }) => {
  const { login, verifyTotp, verifyEmailOtp, resendEmailOtp, completePasswordSetup } = useLearner();
  const { isDarkMode, toggleTheme } = useTheme();

  // Determine view based on URL pathname, invite query params, or prop
  const getModeFromPath = useCallback((): 'home' | 'login' | 'register' => {
    const path = window.location.pathname.toLowerCase();
    const params = new URLSearchParams(window.location.search || '');
    if (params.get('invite') || params.get('inviteToken')) return 'login';
    if (path === '/register') return 'register';
    if (path === '/login' || path.startsWith('/staff')) return 'login';
    if (path === '/' || path === '/index.html' || path === '/hero' || path === '/preview-hero')
      return 'home';
    return initialMode || 'home';
  }, [initialMode]);

  const [mode, setMode] = useState<'home' | 'login' | 'register'>(getModeFromPath);

  // QA BUG-006: every view change (landing <-> login <-> register) starts at the top of the page
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [mode]);

  // QA BUG-025: /staff/* sign-in is the staff portal entry (provisioned accounts, no self-registration)
  const isStaffPortal = window.location.pathname.toLowerCase().startsWith('/staff');
  const goToSignIn = (path: '/login' | '/staff/login') => {
    // The other portal starts with an empty form: never carry a typed password across
    setEmail('');
    setPassword('');
    setShowPassword(false);
    setLoginFieldErrors({});
    window.history.pushState(null, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  // QA BUG-016: per-view browser tab titles
  usePageTitle(
    mode === 'login'
      ? isStaffPortal
        ? 'Staff Sign In'
        : 'Sign In'
      : mode === 'register'
        ? 'Create Account'
        : null
  );

  // Sync mode with browser history and URL path
  const navigateTo = (newMode: 'home' | 'login' | 'register') => {
    setMode(newMode);
    setErrorMessage('');
    const currentPath = window.location.pathname.toLowerCase();
    const targetPath =
      newMode === 'home'
        ? currentPath === '/hero' || currentPath === '/preview-hero'
          ? currentPath
          : '/'
        : `/${newMode}`;
    if (window.location.pathname !== targetPath) {
      window.history.pushState(null, '', targetPath);
    }
  };

  useEffect(() => {
    const handlePopState = () => {
      setMode(getModeFromPath());
      setErrorMessage('');
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [getModeFromPath]);

  // Form Fields State (login only — register is handled by RegisterScreen)
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // 2FA / TOTP State (for Admin and Evaluator accounts)
  const [isTotpStep, setIsTotpStep] = useState(false);
  const [totpChallengeToken, setTotpChallengeToken] = useState('');
  const [totpUserId, setTotpUserId] = useState('');
  const [totpUserRole, setTotpUserRole] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [useBackupCode, setUseBackupCode] = useState(false);

  // Email OTP State (for Student and standard accounts)
  const [isEmailOtpStep, setIsEmailOtpStep] = useState(false);
  const [otpChallengeId, setOtpChallengeId] = useState('');
  const [maskedEmail, setMaskedEmail] = useState('');
  const [emailOtpCode, setEmailOtpCode] = useState('');
  const [otpExpiresInSeconds, setOtpExpiresInSeconds] = useState(300);
  const [resendCooldown, setResendCooldown] = useState(60);
  const [resendSuccessMessage, setResendSuccessMessage] = useState('');

  // Forced Password Change Challenge & Staff Invite Activation State (in-memory only)
  const [passwordSetupMode, setPasswordSetupMode] = useState<'none' | 'challenge' | 'invite'>(
    'none'
  );
  const [passwordChangeChallengeToken, setPasswordChangeChallengeToken] = useState('');
  const [inviteToken, setInviteToken] = useState('');
  const [inviteTotpRequired, setInviteTotpRequired] = useState(false);
  const [inviteTotpCode, setInviteTotpCode] = useState('');
  const [passwordSetupRole, setPasswordSetupRole] = useState('');
  const [passwordSetupWarning, setPasswordSetupWarning] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);

  // UI State
  const [showPassword, setShowPassword] = useState(false);
  const [loginFieldErrors, setLoginFieldErrors] = useState<{ email?: string; password?: string }>(
    {}
  );
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const isSubmittingRef = React.useRef(false);

  // Detect `/staff/login?invite=<token>&email=<email>` in URL on mount, move token into state, and scrub URL
  useEffect(() => {
    const params = new URLSearchParams(window.location.search || '');
    const queryInvite = (params.get('invite') || params.get('inviteToken') || '').trim();
    const queryEmail = (params.get('email') || '').trim();
    if (queryInvite) {
      setInviteToken(queryInvite);
      if (queryEmail) {
        setEmail(queryEmail);
      }
      setPasswordSetupMode('invite');
      setMode('login');
      setErrorMessage('');
      if (window.location.search) {
        window.history.replaceState(null, '', window.location.pathname || '/staff/login');
      }
    }
  }, []);

  // Countdown timer for OTP expiry and resend cooldown
  useEffect(() => {
    if (!isEmailOtpStep) return;
    const interval = setInterval(() => {
      setOtpExpiresInSeconds((prev) => (prev > 0 ? prev - 1 : 0));
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [isEmailOtpStep]);

  // Handle Login Submit (Unified for Student, Entrepreneur, Admin)
  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading || isSubmittingRef.current) return;
    setErrorMessage('');
    setResendSuccessMessage('');

    const cleanEmail = email.trim();
    // Inline field messages, styled like registration, instead of the browser's pop-ups
    const fieldErrors = {
      email: getEmailError(cleanEmail) || undefined,
      password: password ? undefined : 'Password is required.',
    };
    setLoginFieldErrors(fieldErrors);
    if (fieldErrors.email || fieldErrors.password) {
      document.getElementById(fieldErrors.email ? 'login-email' : 'login-password')?.focus();
      return;
    }

    isSubmittingRef.current = true;
    setIsLoading(true);
    try {
      const res = await login(cleanEmail, password, isStaffPortal ? 'staff' : undefined);
      // Admin or staff accounts with 2FA enabled require second factor
      if (res.totpRequired && res.totpChallengeToken) {
        setTotpChallengeToken(res.totpChallengeToken);
        setTotpUserId(res.userId || '');
        setTotpUserRole(res.role || 'admin');
        setIsTotpStep(true);
        setErrorMessage('');
        return;
      }
      // Email OTP verification required
      if (res.otpRequired && res.challengeId) {
        setOtpChallengeId(res.challengeId);
        setMaskedEmail(res.maskedEmail || cleanEmail);
        setOtpExpiresInSeconds(res.expiresInSeconds || 300);
        setResendCooldown(res.resendCooldownSeconds || 60);
        setIsEmailOtpStep(true);
        setErrorMessage('');
        return;
      }
      // Forced password change required before dashboard session is issued
      if (res.mustChangePassword && res.passwordChangeChallengeToken) {
        setPasswordChangeChallengeToken(res.passwordChangeChallengeToken);
        setPasswordSetupRole(res.role || 'evaluator');
        setPasswordSetupWarning('');
        setPassword('');
        setPasswordSetupMode('challenge');
        setErrorMessage('');
        return;
      }
      if (res.success) {
        if (onSuccess) onSuccess(res.user?.role || res.role);
      } else {
        setErrorMessage(res.error || 'Email or password is incorrect.');
      }
    } catch {
      setErrorMessage("We couldn't sign you in right now. Please try again.");
    } finally {
      isSubmittingRef.current = false;
      setIsLoading(false);
    }
  };

  // Handle Email OTP Verification Submit
  const handleEmailOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading || isSubmittingRef.current) return;
    setErrorMessage('');
    setResendSuccessMessage('');

    const cleanCode = emailOtpCode.trim();
    if (!cleanCode || cleanCode.length !== 6) {
      setErrorMessage('Please enter the 6-digit verification code sent to your email.');
      return;
    }

    isSubmittingRef.current = true;
    setIsLoading(true);
    try {
      const res = await verifyEmailOtp(otpChallengeId, cleanCode);
      if (res.mustChangePassword && res.passwordChangeChallengeToken) {
        setPasswordChangeChallengeToken(res.passwordChangeChallengeToken);
        setPasswordSetupRole(res.role || 'learner');
        setPasswordSetupWarning('');
        setIsEmailOtpStep(false);
        setEmailOtpCode('');
        setPassword('');
        setPasswordSetupMode('challenge');
        setErrorMessage('');
        return;
      }
      if (res.success) {
        if (onSuccess) onSuccess(res.user?.role || res.role);
      } else {
        setErrorMessage(res.error || 'Invalid or expired OTP code.');
      }
    } catch {
      setErrorMessage('Unable to verify OTP right now. Please try again.');
    } finally {
      isSubmittingRef.current = false;
      setIsLoading(false);
    }
  };

  // Handle Resend Email OTP
  const handleResendEmailOtp = async () => {
    if (resendCooldown > 0 || isLoading) return;
    setErrorMessage('');
    setResendSuccessMessage('');
    setIsLoading(true);
    try {
      const res = await resendEmailOtp(otpChallengeId);
      if (res.success) {
        setOtpExpiresInSeconds(res.expiresInSeconds || 300);
        setResendCooldown(res.resendCooldownSeconds || 60);
        setEmailOtpCode('');
        setResendSuccessMessage('A new verification code has been sent to your email.');
      } else {
        setErrorMessage(res.error || 'Failed to resend verification code.');
      }
    } catch {
      setErrorMessage('Network error while resending verification code.');
    } finally {
      setIsLoading(false);
    }
  };

  // Handle 2FA Verification Submit
  const handleTotpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading || isSubmittingRef.current) return;
    setErrorMessage('');

    const cleanCode = totpCode.trim();
    if (!cleanCode) {
      setErrorMessage(
        useBackupCode
          ? 'Please enter your backup code.'
          : 'Please enter your 6-digit authenticator code.'
      );
      return;
    }

    isSubmittingRef.current = true;
    setIsLoading(true);
    try {
      const res = await verifyTotp(totpChallengeToken, cleanCode, useBackupCode, totpUserId);
      if (res.mustChangePassword && res.passwordChangeChallengeToken) {
        setTotpChallengeToken('');
        setTotpCode('');
        setIsTotpStep(false);
        setPassword('');
        setPasswordChangeChallengeToken(res.passwordChangeChallengeToken);
        setPasswordSetupRole(res.role || totpUserRole);
        setPasswordSetupWarning(res.warning || '');
        setPasswordSetupMode('challenge');
        setErrorMessage('');
        return;
      }
      if (res.success) {
        setTotpChallengeToken('');
        if (onSuccess) onSuccess(res.user?.role || res.role || totpUserRole);
      } else {
        setErrorMessage(res.error || 'Invalid 2FA verification code.');
      }
    } catch {
      setErrorMessage('Unable to verify 2FA code right now. Please try again.');
    } finally {
      isSubmittingRef.current = false;
      setIsLoading(false);
    }
  };

  const resetPasswordSetupToLogin = () => {
    setPasswordSetupMode('none');
    setPasswordChangeChallengeToken('');
    setInviteToken('');
    setInviteTotpRequired(false);
    setInviteTotpCode('');
    setPasswordSetupRole('');
    setPasswordSetupWarning('');
    setNewPassword('');
    setConfirmNewPassword('');
    setPassword('');
    setErrorMessage('');
  };

  const handlePasswordSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading || isSubmittingRef.current) return;
    setErrorMessage('');

    if (newPassword.length < 8) {
      setErrorMessage('New password must be at least 8 characters long.');
      return;
    }
    if (isCommonPassword(newPassword)) {
      setErrorMessage(
        'This password is too common or easily guessed. Please choose a more secure password.'
      );
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setErrorMessage('New password and confirmation do not match.');
      return;
    }

    if (passwordSetupMode === 'invite') {
      const cleanEmail = email.trim();
      if (!cleanEmail || !cleanEmail.includes('@') || !inviteToken.trim()) {
        setErrorMessage('A valid invitation link and email address are required.');
        return;
      }
    } else if (!passwordChangeChallengeToken.trim()) {
      setErrorMessage('Password-change verification expired. Please sign in again.');
      return;
    }

    isSubmittingRef.current = true;
    setIsLoading(true);
    try {
      const res =
        passwordSetupMode === 'invite'
          ? await completePasswordSetup({
              mode: 'invite',
              email: email.trim(),
              inviteToken: inviteToken.trim(),
              newPassword,
              ...(inviteTotpCode.trim() ? { totpCode: inviteTotpCode.trim() } : {}),
            })
          : await completePasswordSetup({
              mode: 'challenge',
              passwordChangeChallengeToken,
              newPassword,
            });

      if (res.success) {
        setPasswordChangeChallengeToken('');
        setInviteToken('');
        setInviteTotpCode('');
        setInviteTotpRequired(false);
        setPasswordSetupMode('none');
        setPasswordSetupWarning('');
        setNewPassword('');
        setConfirmNewPassword('');
        setPassword('');
        if (onSuccess) onSuccess(res.role || passwordSetupRole);
      } else {
        if (res.totpRequired || res.code === 'TOTP_REQUIRED') {
          setInviteTotpRequired(true);
        }
        if (
          passwordSetupMode === 'challenge' &&
          (res.code === 'PASSWORD_CHANGE_CHALLENGE_EXPIRED' ||
            res.code === 'PASSWORD_CHANGE_CHALLENGE_USED' ||
            res.code === 'INVALID_PASSWORD_CHANGE_CHALLENGE' ||
            res.code === 'AUTHENTICATION_REQUIRED' ||
            res.code === 'SESSION_VERIFICATION_FAILED')
        ) {
          setPasswordChangeChallengeToken('');
          setNewPassword('');
          setConfirmNewPassword('');
        }
        setErrorMessage(res.error || 'Unable to update password. Please try again.');
      }
    } catch {
      setErrorMessage('Unable to update password right now. Please try again.');
    } finally {
      isSubmittingRef.current = false;
      setIsLoading(false);
    }
  };

  const passwordStrength = calculatePasswordStrength(newPassword);

  // Delegate register mode to the new full 3-step RegisterScreen
  if (mode === 'register') {
    return (
      <RegisterScreen
        onSuccess={onSuccess}
        onNavigateToLogin={() => navigateTo('login')}
        onNavigateToHome={() => navigateTo('home')}
      />
    );
  }

  // Delegate home mode to the 3D PublicHeroScreen
  if (mode === 'home') {
    return (
      <PublicHeroScreen
        onStartJourney={() => navigateTo('register')}
        onSignIn={() => navigateTo('login')}
      />
    );
  }

  return (
    <div
      style={{
        minHeight: '100vh',
        width: '100%',
        backgroundColor: 'var(--aiims-bg-page, #F8F9FE)',
        backgroundImage: isDarkMode
          ? 'radial-gradient(circle at 50% 20%, rgba(139, 92, 246, 0.14) 0%, transparent 60%)'
          : 'radial-gradient(circle at 50% 20%, rgba(109, 93, 251, 0.08) 0%, transparent 60%)',
        fontFamily: "'Plus Jakarta Sans', 'Inter', -apple-system, sans-serif",
        color: 'var(--aiims-text-primary, #0F172A)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '32px 16px',
        boxSizing: 'border-box',
        overflowX: 'hidden',
        position: 'relative',
      }}
    >
      {/* Logged-out Theme Toggle */}
      <button
        id="login-theme-toggle-btn"
        className="aiims-tap-icon aiims-tap-toggle"
        onClick={toggleTheme}
        aria-label={isDarkMode ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
        title={isDarkMode ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
        style={{
          position: 'absolute',
          top: '20px',
          right: '24px',
          width: '38px',
          height: '38px',
          borderRadius: '50%',
          backgroundColor: 'var(--aiims-bg-card, #ffffff)',
          border: '1px solid var(--aiims-border-card, #E2E8F0)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          color: isDarkMode ? '#fbbf24' : '#4f46e5',
          boxShadow: 'var(--aiims-shadow-card, 0 2px 8px rgba(0,0,0,0.06))',
          transition: 'all 0.2s ease',
          zIndex: 50,
        }}
      >
        {isDarkMode ? <Sun size={18} /> : <Moon size={18} />}
      </button>
      <style>{`
        .aiims-fade-in, .ainova-fade-in {
          animation: aiimsFadeIn 0.35s cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }
        @keyframes aiimsFadeIn {
          from { opacity: 0; transform: translateY(12px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes ainovaFadeIn {
          from { opacity: 0; transform: translateY(12px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes aiimsSpin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }

        .aiims-btn-primary, .ainova-btn-primary {
          background: #5B4BFF;
          color: #ffffff;
          border: 1px solid #5B4BFF;
          box-shadow: 0 4px 14px -2px rgba(91, 75, 255, 0.35);
          transition: all 0.2s ease;
          outline: none;
          cursor: pointer;
        }
        .aiims-btn-primary:hover:not(:disabled), .ainova-btn-primary:hover:not(:disabled) {
          background: #4338CA;
          border-color: #4338CA;
          transform: translateY(-1px);
          box-shadow: 0 6px 20px -2px rgba(91, 75, 255, 0.45);
        }
        .aiims-btn-primary:focus-visible, .ainova-btn-primary:focus-visible {
          ring: 3px solid rgba(91, 75, 255, 0.4);
          outline: 2px solid #5B4BFF;
        }
        .aiims-btn-primary:disabled, .ainova-btn-primary:disabled {
          opacity: 0.65;
          cursor: not-allowed;
          transform: none;
        }

        .aiims-btn-secondary, .ainova-btn-secondary {
          background: var(--aiims-bg-card, #ffffff);
          color: var(--aiims-text-primary, #1E293B);
          border: 1.5px solid var(--aiims-border-card, #E2E8F0);
          box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);
          transition: all 0.2s ease;
          outline: none;
          cursor: pointer;
        }
        .aiims-btn-secondary:hover, .ainova-btn-secondary:hover {
          background: var(--aiims-bg-card-hover, #F8FAFC);
          border-color: var(--aiims-border-card, #CBD5E1);
          color: var(--aiims-text-heading, #0F172A);
          transform: translateY(-1px);
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.06);
        }
        .aiims-btn-secondary:focus-visible, .ainova-btn-secondary:focus-visible {
          outline: 2px solid #5B4BFF;
        }

        .aiims-input, .ainova-input {
          width: 100%;
          padding: 12px 14px;
          border-radius: 10px;
          border: 1.5px solid var(--aiims-input-border, #E2E8F0);
          background-color: var(--aiims-input-bg, #ffffff);
          color: var(--aiims-input-text, #0F172A);
          font-size: 14px;
          font-family: inherit;
          transition: border-color 0.2s ease, box-shadow 0.2s ease;
          box-sizing: border-box;
          outline: none;
        }
        .aiims-input:focus, .ainova-input:focus {
          border-color: #5B4BFF;
          box-shadow: 0 0 0 3px rgba(91, 75, 255, 0.12);
        }
        .aiims-input::placeholder, .ainova-input::placeholder {
          color: var(--aiims-text-muted, #94A3B8);
        }
      `}</style>

      {/* ==================================================== */}
      {/* LOGIN PAGE                                           */}
      {/* ==================================================== */}
      <div
        className="aiims-fade-in"
        style={{
          maxWidth: '440px',
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
        }}
      >
        {/* Top Brand Logo & Back to Home */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            marginBottom: '20px',
            gap: '8px',
          }}
        >
          <AiimsLogo size="lg" showWordmark={true} onClick={() => navigateTo('home')} />
          <button
            type="button"
            className="aiims-tap-link"
            onClick={() => navigateTo('home')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              background: 'none',
              border: 'none',
              color: 'var(--aiims-text-secondary, #64748B)',
              fontSize: '12.5px',
              fontWeight: 600,
              cursor: 'pointer',
              padding: '4px 8px',
              borderRadius: '8px',
              transition: 'all 0.15s ease',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.color = '#5B4BFF')}
            onMouseLeave={(e) =>
              (e.currentTarget.style.color = 'var(--aiims-text-secondary, #64748B)')
            }
          >
            <ArrowLeft size={13} /> Back to Home
          </button>
        </div>

        {/* Card Container */}
        <div
          style={{
            width: '100%',
            backgroundColor: 'var(--aiims-bg-card, #ffffff)',
            borderRadius: '20px',
            border: '1px solid var(--aiims-border-card, #E2E8F0)',
            padding: '36px 32px',
            boxShadow: 'var(--aiims-shadow-card, 0 20px 40px -15px rgba(0, 0, 0, 0.06))',
            boxSizing: 'border-box',
          }}
        >
          {passwordSetupMode !== 'none' ? (
            <>
              <div style={{ textAlign: 'center', marginBottom: '24px' }}>
                <div
                  style={{
                    width: '52px',
                    height: '52px',
                    borderRadius: '14px',
                    backgroundColor: isDarkMode ? 'rgba(91, 75, 255, 0.2)' : '#EEF2FF',
                    color: '#5B4BFF',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    margin: '0 auto 12px auto',
                  }}
                >
                  <Lock size={26} />
                </div>
                <h2
                  style={{
                    fontSize: '22px',
                    fontWeight: 800,
                    color: 'var(--aiims-text-heading, #0F172A)',
                    letterSpacing: '-0.5px',
                    margin: '0 0 6px 0',
                  }}
                >
                  {passwordSetupMode === 'invite'
                    ? 'Activate Staff Account'
                    : 'Set Permanent Password'}
                </h2>
                <p
                  style={{
                    fontSize: '13px',
                    color: 'var(--aiims-text-secondary, #64748B)',
                    margin: 0,
                    lineHeight: 1.5,
                  }}
                >
                  {passwordSetupMode === 'invite'
                    ? 'Create your permanent password to activate your invitation link.'
                    : 'Your account requires a new permanent password before opening your dashboard.'}
                </p>
              </div>

              {passwordSetupWarning && (
                <div
                  style={{
                    backgroundColor: isDarkMode ? 'rgba(245, 158, 11, 0.15)' : '#FFFBEB',
                    border: isDarkMode ? '1px solid rgba(245, 158, 11, 0.35)' : '1px solid #FDE68A',
                    color: isDarkMode ? '#FCD34D' : '#92400E',
                    padding: '10px 14px',
                    borderRadius: '10px',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    marginBottom: '16px',
                  }}
                >
                  {passwordSetupWarning}
                </div>
              )}

              {errorMessage && (
                <div
                  style={{
                    backgroundColor: isDarkMode ? 'rgba(239, 68, 68, 0.15)' : '#FEF2F2',
                    border: isDarkMode ? '1px solid rgba(239, 68, 68, 0.35)' : '1px solid #FCA5A5',
                    color: isDarkMode ? '#FCA5A5' : '#991B1B',
                    padding: '12px 14px',
                    borderRadius: '10px',
                    fontSize: '13px',
                    fontWeight: 600,
                    marginBottom: '20px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                  }}
                >
                  <AlertCircle
                    style={{
                      width: '16px',
                      height: '16px',
                      flexShrink: 0,
                      color: isDarkMode ? '#EF4444' : '#DC2626',
                    }}
                  />
                  <span>{errorMessage}</span>
                </div>
              )}

              <form
                onSubmit={handlePasswordSetupSubmit}
                style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
              >
                {passwordSetupMode === 'invite' && (
                  <div>
                    <label
                      htmlFor="staff-invite-email"
                      style={{
                        display: 'block',
                        fontSize: '13px',
                        fontWeight: 650,
                        color: 'var(--aiims-text-secondary, #334155)',
                        marginBottom: '6px',
                      }}
                    >
                      Staff Email
                    </label>
                    <input
                      id="staff-invite-email"
                      name="email"
                      autoComplete="email"
                      type="email"
                      className="aiims-input"
                      placeholder="staff@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      disabled={isLoading}
                      required
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="setup-new-password"
                    style={{
                      display: 'block',
                      fontSize: '13px',
                      fontWeight: 650,
                      color: 'var(--aiims-text-secondary, #334155)',
                      marginBottom: '6px',
                    }}
                  >
                    New Password (min 8 characters)
                  </label>
                  <div style={{ position: 'relative' }}>
                    <input
                      id="setup-new-password"
                      name="new-password"
                      autoComplete="new-password"
                      type={showNewPassword ? 'text' : 'password'}
                      className="aiims-input"
                      placeholder="Choose a strong permanent password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      disabled={isLoading}
                      minLength={8}
                      required
                      style={{ paddingRight: '42px' }}
                    />
                    <button
                      type="button"
                      className="aiims-tap-icon aiims-tap-eye"
                      onClick={() => setShowNewPassword((prev) => !prev)}
                      aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                      style={{
                        position: 'absolute',
                        right: '12px',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        background: 'none',
                        border: 'none',
                        cursor: 'pointer',
                        color: 'var(--aiims-text-muted, #64748B)',
                        padding: 0,
                        display: 'flex',
                      }}
                    >
                      {showNewPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                  {newPassword.length > 0 && (
                    <div
                      style={{
                        marginTop: '6px',
                        fontSize: '12px',
                        fontWeight: 600,
                        color: passwordStrength.color,
                      }}
                    >
                      Strength: {passwordStrength.label}
                    </div>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="setup-confirm-new-password"
                    style={{
                      display: 'block',
                      fontSize: '13px',
                      fontWeight: 650,
                      color: 'var(--aiims-text-secondary, #334155)',
                      marginBottom: '6px',
                    }}
                  >
                    Confirm New Password
                  </label>
                  <input
                    id="setup-confirm-new-password"
                    name="confirm-new-password"
                    autoComplete="new-password"
                    type={showNewPassword ? 'text' : 'password'}
                    className="aiims-input"
                    placeholder="Re-enter your new password"
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    disabled={isLoading}
                    minLength={8}
                    required
                  />
                </div>

                {passwordSetupMode === 'invite' && inviteTotpRequired && (
                  <div>
                    <label
                      style={{
                        display: 'block',
                        fontSize: '13px',
                        fontWeight: 650,
                        color: 'var(--aiims-text-secondary, #334155)',
                        marginBottom: '6px',
                      }}
                    >
                      2FA Authenticator or Backup Code
                    </label>
                    <input
                      aria-label="2FA authenticator or backup code"
                      autoComplete="one-time-code"
                      type="text"
                      className="aiims-input"
                      placeholder="123456 or backup code"
                      value={inviteTotpCode}
                      onChange={(e) => setInviteTotpCode(e.target.value)}
                      disabled={isLoading}
                      required
                    />
                  </div>
                )}

                <button
                  type="submit"
                  className="aiims-btn-primary"
                  disabled={
                    isLoading ||
                    (passwordSetupMode === 'challenge' && !passwordChangeChallengeToken.trim()) ||
                    (passwordSetupMode === 'invite' && !inviteToken.trim())
                  }
                  style={{
                    width: '100%',
                    padding: '13px',
                    borderRadius: '10px',
                    fontSize: '14px',
                    fontWeight: 700,
                    marginTop: '4px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                  }}
                >
                  {isLoading ? (
                    <>
                      <Loader2 size={16} style={{ animation: 'aiimsSpin 1s linear infinite' }} />
                      Updating Password...
                    </>
                  ) : (
                    'Save Password & Continue'
                  )}
                </button>

                <button
                  type="button"
                  onClick={resetPasswordSetupToLogin}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--aiims-text-secondary, #64748B)',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    padding: '4px',
                    textAlign: 'center',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '4px',
                  }}
                >
                  <ArrowLeft size={13} /> Back to Sign In
                </button>
              </form>
            </>
          ) : isEmailOtpStep ? (
            <>
              {/* Email OTP Verification View */}
              <div style={{ textAlign: 'center', marginBottom: '24px' }}>
                <div
                  style={{
                    width: '52px',
                    height: '52px',
                    borderRadius: '14px',
                    backgroundColor: isDarkMode ? 'rgba(91, 75, 255, 0.2)' : '#EEF2FF',
                    color: '#5B4BFF',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    margin: '0 auto 12px auto',
                  }}
                >
                  <Mail size={28} />
                </div>
                <h2
                  style={{
                    fontSize: '22px',
                    fontWeight: 800,
                    color: 'var(--aiims-text-heading, #0F172A)',
                    letterSpacing: '-0.5px',
                    margin: '0 0 6px 0',
                  }}
                >
                  Verify Your Email
                </h2>
                <p
                  style={{
                    fontSize: '13.5px',
                    color: 'var(--aiims-text-secondary, #64748B)',
                    margin: '0 0 4px 0',
                    lineHeight: 1.5,
                  }}
                >
                  We sent a 6-digit verification code to
                </p>
                <div
                  style={{
                    display: 'inline-block',
                    fontSize: '14px',
                    fontWeight: 700,
                    color: 'var(--aiims-text-heading, #0F172A)',
                    backgroundColor: isDarkMode ? 'rgba(255, 255, 255, 0.06)' : '#F1F5F9',
                    padding: '4px 12px',
                    borderRadius: '6px',
                    fontFamily: 'monospace',
                  }}
                >
                  {maskedEmail || email}
                </div>
              </div>

              {/* Resend Confirmation Banner */}
              {resendSuccessMessage && (
                <div
                  style={{
                    backgroundColor: isDarkMode ? 'rgba(16, 185, 129, 0.15)' : '#ECFDF5',
                    border: isDarkMode ? '1px solid rgba(16, 185, 129, 0.35)' : '1px solid #A7F3D0',
                    color: isDarkMode ? '#6EE7B7' : '#065F46',
                    padding: '10px 14px',
                    borderRadius: '10px',
                    fontSize: '13px',
                    fontWeight: 600,
                    marginBottom: '16px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                  }}
                >
                  <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
                  <span>{resendSuccessMessage}</span>
                </div>
              )}

              {/* Error Notification */}
              {errorMessage && (
                <div
                  style={{
                    backgroundColor: isDarkMode ? 'rgba(239, 68, 68, 0.15)' : '#FEF2F2',
                    border: isDarkMode ? '1px solid rgba(239, 68, 68, 0.35)' : '1px solid #FCA5A5',
                    color: isDarkMode ? '#FCA5A5' : '#991B1B',
                    padding: '12px 14px',
                    borderRadius: '10px',
                    fontSize: '13px',
                    fontWeight: 600,
                    marginBottom: '20px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                  }}
                >
                  <AlertCircle
                    style={{
                      width: '16px',
                      height: '16px',
                      flexShrink: 0,
                      color: isDarkMode ? '#EF4444' : '#DC2626',
                    }}
                  />
                  <span>{errorMessage}</span>
                </div>
              )}

              <form
                onSubmit={handleEmailOtpSubmit}
                style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
              >
                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: '6px',
                    }}
                  >
                    <label
                      htmlFor="login-email-otp"
                      style={{
                        fontSize: '13px',
                        fontWeight: 650,
                        color: 'var(--aiims-text-secondary, #334155)',
                      }}
                    >
                      6-Digit Security Code
                    </label>
                    <span
                      style={{
                        fontSize: '12px',
                        color:
                          otpExpiresInSeconds <= 60
                            ? '#EF4444'
                            : 'var(--aiims-text-muted, #64748B)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        fontWeight: 600,
                      }}
                    >
                      <Clock size={12} />
                      {otpExpiresInSeconds > 0
                        ? `Expires in ${Math.floor(otpExpiresInSeconds / 60)}:${(otpExpiresInSeconds % 60).toString().padStart(2, '0')}`
                        : 'Code expired'}
                    </span>
                  </div>
                  <input
                    id="login-email-otp"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]*"
                    className="aiims-input"
                    autoFocus
                    placeholder="123456"
                    value={emailOtpCode}
                    onChange={(e) => {
                      const val = e.target.value.replace(/\D/g, '').slice(0, 6);
                      setEmailOtpCode(val);
                      if (errorMessage) setErrorMessage('');
                    }}
                    disabled={isLoading || otpExpiresInSeconds <= 0}
                    maxLength={6}
                    style={{
                      textAlign: 'center',
                      fontSize: '22px',
                      letterSpacing: '8px',
                      fontWeight: 800,
                    }}
                    required
                  />
                </div>

                <button
                  type="submit"
                  className="aiims-btn-primary"
                  disabled={
                    isLoading || emailOtpCode.trim().length !== 6 || otpExpiresInSeconds <= 0
                  }
                  style={{
                    width: '100%',
                    padding: '13px',
                    borderRadius: '10px',
                    fontSize: '14px',
                    fontWeight: 700,
                    marginTop: '4px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                  }}
                >
                  {isLoading ? (
                    <>
                      <Loader2 size={16} style={{ animation: 'aiimsSpin 1s linear infinite' }} />
                      Verifying code...
                    </>
                  ) : (
                    'Verify & Sign In'
                  )}
                </button>

                {/* Resend OTP Button */}
                <div style={{ textAlign: 'center', marginTop: '6px' }}>
                  <button
                    type="button"
                    onClick={handleResendEmailOtp}
                    disabled={resendCooldown > 0 || isLoading}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: resendCooldown > 0 ? 'var(--aiims-text-muted, #94A3B8)' : '#5B4BFF',
                      fontSize: '12.5px',
                      fontWeight: 650,
                      cursor: resendCooldown > 0 ? 'not-allowed' : 'pointer',
                      padding: '4px',
                      transition: 'color 0.2s',
                    }}
                  >
                    {resendCooldown > 0
                      ? `Resend code in ${resendCooldown}s`
                      : "Didn't receive code? Resend OTP"}
                  </button>
                </div>

                {/* Back to Login Button */}
                <button
                  type="button"
                  onClick={() => {
                    setIsEmailOtpStep(false);
                    setEmailOtpCode('');
                    setErrorMessage('');
                    setResendSuccessMessage('');
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--aiims-text-secondary, #64748B)',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    padding: '4px',
                    textAlign: 'center',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '4px',
                    marginTop: '8px',
                  }}
                >
                  <ArrowLeft size={13} /> Back to Email & Password
                </button>
              </form>
            </>
          ) : !isTotpStep ? (
            <>
              <div style={{ textAlign: 'center', marginBottom: '24px' }}>
                <h2
                  style={{
                    fontSize: '24px',
                    fontWeight: 800,
                    color: 'var(--aiims-text-heading, #0F172A)',
                    letterSpacing: '-0.5px',
                    margin: '0 0 6px 0',
                  }}
                >
                  {isStaffPortal ? 'AIIMS Staff Sign In' : 'Welcome to AIIMS'}
                </h2>
                <p
                  style={{
                    fontSize: '13.5px',
                    color: 'var(--aiims-text-secondary, #64748B)',
                    margin: '0 0 12px 0',
                  }}
                >
                  {isStaffPortal
                    ? 'For evaluators and administrators. Staff accounts are created by an AIIMS administrator.'
                    : 'Sign in to continue your AI learning journey.'}
                </p>
                {isStaffPortal && (
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '4px 12px',
                      borderRadius: '999px',
                      backgroundColor: isDarkMode ? 'rgba(99, 102, 241, 0.15)' : '#EEF2FF',
                      border: isDarkMode
                        ? '1px solid rgba(99, 102, 241, 0.3)'
                        : '1px solid #C7D2FE',
                      fontSize: '11.5px',
                      fontWeight: 650,
                      color: isDarkMode ? '#A5B4FC' : '#4338CA',
                    }}
                  >
                    <span>Evaluator</span>
                    <span style={{ opacity: 0.5 }}>•</span>
                    <span>Admin</span>
                  </div>
                )}
                {isStaffPortal && (
                  <p
                    style={{
                      fontSize: '12.5px',
                      color: 'var(--aiims-text-muted, #64748B)',
                      margin: '12px 0 0 0',
                      lineHeight: 1.5,
                    }}
                  >
                    Staff accounts are expected to set up two-factor authentication. Once it is set
                    up, you will be asked for your 6-digit authenticator code after your password.
                  </p>
                )}
              </div>

              {/* Error Notification */}
              {errorMessage && (
                <div
                  style={{
                    backgroundColor: isDarkMode ? 'rgba(239, 68, 68, 0.15)' : '#FEF2F2',
                    border: isDarkMode ? '1px solid rgba(239, 68, 68, 0.35)' : '1px solid #FCA5A5',
                    color: isDarkMode ? '#FCA5A5' : '#991B1B',
                    padding: '12px 14px',
                    borderRadius: '10px',
                    fontSize: '13px',
                    fontWeight: 600,
                    marginBottom: '20px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                  }}
                >
                  <AlertCircle
                    style={{
                      width: '16px',
                      height: '16px',
                      flexShrink: 0,
                      color: isDarkMode ? '#EF4444' : '#DC2626',
                    }}
                  />
                  <span>{errorMessage}</span>
                </div>
              )}

              <form
                onSubmit={handleLoginSubmit}
                noValidate
                style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
              >
                {/* Email */}
                <div>
                  <label
                    htmlFor="login-email"
                    style={{
                      display: 'block',
                      fontSize: '13px',
                      fontWeight: 650,
                      color: 'var(--aiims-text-secondary, #334155)',
                      marginBottom: '6px',
                    }}
                  >
                    Email
                  </label>
                  <input
                    id="login-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    inputMode="email"
                    className="aiims-input"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (loginFieldErrors.email) {
                        setLoginFieldErrors((prev) => ({ ...prev, email: undefined }));
                      }
                    }}
                    disabled={isLoading}
                    required
                    aria-invalid={Boolean(loginFieldErrors.email)}
                    aria-describedby={loginFieldErrors.email ? 'login-email-error' : undefined}
                    style={loginFieldErrors.email ? { borderColor: '#EF4444' } : undefined}
                  />
                  {loginFieldErrors.email && (
                    <p id="login-email-error" role="alert" style={loginFieldErrorStyle}>
                      {loginFieldErrors.email}
                    </p>
                  )}
                </div>

                {/* Password */}
                <div>
                  <label
                    htmlFor="login-password"
                    style={{
                      display: 'block',
                      fontSize: '13px',
                      fontWeight: 650,
                      color: 'var(--aiims-text-secondary, #334155)',
                      marginBottom: '6px',
                    }}
                  >
                    Password
                  </label>
                  <div style={{ position: 'relative' }}>
                    <input
                      id="login-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      className="aiims-input"
                      placeholder="Enter your password"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (loginFieldErrors.password) {
                          setLoginFieldErrors((prev) => ({ ...prev, password: undefined }));
                        }
                      }}
                      disabled={isLoading}
                      required
                      aria-invalid={Boolean(loginFieldErrors.password)}
                      aria-describedby={
                        loginFieldErrors.password ? 'login-password-error' : undefined
                      }
                      style={loginFieldErrors.password ? { borderColor: '#EF4444' } : undefined}
                    />
                    <button
                      type="button"
                      className="aiims-tap-icon aiims-tap-eye"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      style={{
                        position: 'absolute',
                        right: '10px',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        background: 'none',
                        border: 'none',
                        color: 'var(--aiims-text-muted, #64748B)',
                        cursor: 'pointer',
                        padding: '4px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        borderRadius: '6px',
                      }}
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                  {loginFieldErrors.password && (
                    <p id="login-password-error" role="alert" style={loginFieldErrorStyle}>
                      {loginFieldErrors.password}
                    </p>
                  )}
                  {/* No self-service reset yet: say plainly who can help (BUG-019) */}
                  <p
                    style={{
                      margin: '8px 0 0',
                      fontSize: '12.5px',
                      color: 'var(--aiims-text-secondary, #475569)',
                    }}
                  >
                    Forgot password? Email{' '}
                    <a
                      href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('AIIMS password reset')}`}
                      style={{ color: 'var(--aiims-primary)', fontWeight: 700 }}
                    >
                      {SUPPORT_EMAIL}
                    </a>{' '}
                    from your registered address to reset it.
                  </p>
                </div>

                {/* Primary Action Button */}
                <button
                  type="submit"
                  className="aiims-btn-primary"
                  disabled={isLoading}
                  style={{
                    width: '100%',
                    padding: '13px',
                    borderRadius: '10px',
                    fontSize: '14px',
                    fontWeight: 700,
                    marginTop: '8px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                  }}
                >
                  {isLoading ? (
                    <>
                      <Loader2 size={16} style={{ animation: 'aiimsSpin 1s linear infinite' }} />
                      Signing in...
                    </>
                  ) : (
                    'Sign In'
                  )}
                </button>
              </form>

              {/* Secondary Navigation */}
              <div
                style={{
                  marginTop: '24px',
                  textAlign: 'center',
                  fontSize: '14px',
                  color: 'var(--aiims-text-secondary, #64748B)',
                }}
              >
                {isStaffPortal ? 'Are you a student?' : "Don't have an account?"}{' '}
                <button
                  type="button"
                  className="aiims-tap-link"
                  onClick={
                    isStaffPortal ? () => goToSignIn('/login') : () => navigateTo('register')
                  }
                  style={{
                    background: 'none',
                    border: 'none',
                    // Theme token: readable on the dark card too (BUG-035)
                    color: 'var(--aiims-primary-text, #4338ca)',
                    fontWeight: 700,
                    cursor: 'pointer',
                    padding: 0,
                    fontSize: 'inherit',
                    fontFamily: 'inherit',
                  }}
                >
                  {isStaffPortal ? 'Student sign in' : 'Register'}
                </button>
              </div>
              {!isStaffPortal && (
                <div
                  style={{
                    marginTop: '10px',
                    textAlign: 'center',
                    fontSize: '13px',
                    color: 'var(--aiims-text-secondary, #64748B)',
                  }}
                >
                  Evaluator or administrator?{' '}
                  <AppLink
                    href="/staff/login"
                    onNavigate={() => goToSignIn('/staff/login')}
                    className="aiims-tap-link"
                    style={{ color: 'var(--aiims-primary, #5B4BFF)', fontWeight: 700 }}
                  >
                    Staff sign in
                  </AppLink>
                </div>
              )}
            </>
          ) : (
            <>
              {/* 2FA Verification View */}
              <div style={{ textAlign: 'center', marginBottom: '24px' }}>
                <div
                  style={{
                    width: '52px',
                    height: '52px',
                    borderRadius: '14px',
                    backgroundColor: isDarkMode ? 'rgba(91, 75, 255, 0.2)' : '#EEF2FF',
                    color: '#5B4BFF',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    margin: '0 auto 12px auto',
                  }}
                >
                  <ShieldCheck size={28} />
                </div>
                <h2
                  style={{
                    fontSize: '22px',
                    fontWeight: 800,
                    color: 'var(--aiims-text-heading, #0F172A)',
                    letterSpacing: '-0.5px',
                    margin: '0 0 6px 0',
                  }}
                >
                  Two-Factor Verification
                </h2>
                <p
                  style={{
                    fontSize: '13px',
                    color: 'var(--aiims-text-secondary, #64748B)',
                    margin: 0,
                  }}
                >
                  {useBackupCode
                    ? 'Enter a one-time backup recovery code'
                    : 'Enter the 6-digit code from your authenticator app'}
                </p>
              </div>

              {/* Error Notification */}
              {errorMessage && (
                <div
                  style={{
                    backgroundColor: isDarkMode ? 'rgba(239, 68, 68, 0.15)' : '#FEF2F2',
                    border: isDarkMode ? '1px solid rgba(239, 68, 68, 0.35)' : '1px solid #FCA5A5',
                    color: isDarkMode ? '#FCA5A5' : '#991B1B',
                    padding: '12px 14px',
                    borderRadius: '10px',
                    fontSize: '13px',
                    fontWeight: 600,
                    marginBottom: '20px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                  }}
                >
                  <AlertCircle
                    style={{
                      width: '16px',
                      height: '16px',
                      flexShrink: 0,
                      color: isDarkMode ? '#EF4444' : '#DC2626',
                    }}
                  />
                  <span>{errorMessage}</span>
                </div>
              )}

              <form
                onSubmit={handleTotpSubmit}
                style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
              >
                <div>
                  <label
                    htmlFor="login-totp-code"
                    style={{
                      display: 'block',
                      fontSize: '13px',
                      fontWeight: 650,
                      color: 'var(--aiims-text-secondary, #334155)',
                      marginBottom: '6px',
                    }}
                  >
                    {useBackupCode ? 'Backup Recovery Code' : '6-Digit Authenticator Code'}
                  </label>
                  <input
                    id="login-totp-code"
                    autoComplete="one-time-code"
                    type="text"
                    className="aiims-input"
                    autoFocus
                    placeholder={useBackupCode ? 'e.g. 1a2b3c4d' : '123456'}
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    disabled={isLoading}
                    maxLength={useBackupCode ? 20 : 8}
                    style={{
                      textAlign: 'center',
                      fontSize: '18px',
                      letterSpacing: useBackupCode ? '1px' : '4px',
                      fontWeight: 700,
                    }}
                    required
                  />
                </div>

                <button
                  type="submit"
                  className="aiims-btn-primary"
                  disabled={isLoading}
                  style={{
                    width: '100%',
                    padding: '13px',
                    borderRadius: '10px',
                    fontSize: '14px',
                    fontWeight: 700,
                    marginTop: '8px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                  }}
                >
                  {isLoading ? (
                    <>
                      <Loader2 size={16} style={{ animation: 'aiimsSpin 1s linear infinite' }} />
                      Verifying...
                    </>
                  ) : (
                    'Verify & Sign In'
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setUseBackupCode(!useBackupCode);
                    setTotpCode('');
                    setErrorMessage('');
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#5B4BFF',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    padding: '4px',
                    textAlign: 'center',
                  }}
                >
                  {useBackupCode
                    ? 'Use 6-digit Authenticator Code'
                    : 'Having trouble? Use a backup code'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsTotpStep(false);
                    setTotpChallengeToken('');
                    setTotpUserId('');
                    setTotpCode('');
                    setPassword('');
                    setErrorMessage('');
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--aiims-text-secondary, #64748B)',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    padding: '4px',
                    textAlign: 'center',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '4px',
                  }}
                >
                  <ArrowLeft size={13} /> Back to Email & Password
                </button>
              </form>
            </>
          )}

          {/* Store-Required Legal & Support Links */}
          <div
            style={{
              marginTop: '28px',
              paddingTop: '16px',
              borderTop: '1px solid var(--aiims-border-subtle, #E2E8F0)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '12px',
              fontSize: '12px',
              color: 'var(--aiims-text-muted, #94A3B8)',
              flexWrap: 'wrap',
            }}
          >
            <a
              href="/privacy"
              onClick={(e) => {
                e.preventDefault();
                window.history.pushState(null, '', '/privacy');
                window.dispatchEvent(new PopStateEvent('popstate'));
              }}
              className="aiims-tap-link"
              style={{ color: 'inherit', textDecoration: 'none' }}
              onMouseOver={(e) => (e.currentTarget.style.color = '#5B4BFF')}
              onMouseOut={(e) => (e.currentTarget.style.color = 'inherit')}
            >
              Privacy Policy
            </a>
            <span>•</span>
            <a
              href="/terms"
              onClick={(e) => {
                e.preventDefault();
                window.history.pushState(null, '', '/terms');
                window.dispatchEvent(new PopStateEvent('popstate'));
              }}
              className="aiims-tap-link"
              style={{ color: 'inherit', textDecoration: 'none' }}
              onMouseOver={(e) => (e.currentTarget.style.color = '#5B4BFF')}
              onMouseOut={(e) => (e.currentTarget.style.color = 'inherit')}
            >
              Terms of Service
            </a>
            <span>•</span>
            <a
              href="/refunds"
              onClick={(e) => {
                e.preventDefault();
                window.history.pushState(null, '', '/refunds');
                window.dispatchEvent(new PopStateEvent('popstate'));
              }}
              className="aiims-tap-link"
              style={{ color: 'inherit', textDecoration: 'none' }}
              onMouseOver={(e) => (e.currentTarget.style.color = '#5B4BFF')}
              onMouseOut={(e) => (e.currentTarget.style.color = 'inherit')}
            >
              Refunds
            </a>
            <span>•</span>
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="aiims-tap-link"
              style={{ color: 'inherit', textDecoration: 'none' }}
              onMouseOver={(e) => (e.currentTarget.style.color = '#5B4BFF')}
              onMouseOut={(e) => (e.currentTarget.style.color = 'inherit')}
            >
              Support
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};

export default LoginScreen;
