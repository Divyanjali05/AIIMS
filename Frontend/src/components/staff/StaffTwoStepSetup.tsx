import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { apiClient } from '../../api/client';
import { useLearner } from '../../context/LearnerContext';
import { Button } from '../common/Button';
import { InlineAlert } from '../common/InlineAlert';
import { ModalOverlay } from '../common/ModalOverlay';

interface SetupFormProps {
  /** Runs after the staff member has confirmed that the backup codes are saved. */
  onDone: () => void;
  /** Leaves out the cancel button when two-step sign-in is mandatory. */
  onCancel?: () => void;
}

const cardStyle: React.CSSProperties = {
  width: '100%',
  maxWidth: 460,
  maxHeight: 'calc(100vh - 32px)',
  overflowY: 'auto',
  boxSizing: 'border-box',
  padding: 24,
  borderRadius: 16,
  border: '1px solid var(--aiims-border-card)',
  backgroundColor: 'var(--aiims-bg-card)',
  color: 'var(--aiims-text-body)',
  boxShadow: 'var(--aiims-shadow-card)',
  fontSize: 14,
  lineHeight: 1.55,
};

const headingStyle: React.CSSProperties = {
  margin: '0 0 8px',
  fontSize: 20,
  fontWeight: 800,
  color: 'var(--aiims-text-heading)',
};

const codeStyle: React.CSSProperties = {
  fontFamily: 'ui-monospace, Menlo, Consolas, monospace',
  fontWeight: 700,
  color: 'var(--aiims-text-heading)',
  overflowWrap: 'anywhere',
};

const TwoStepSetupForm: React.FC<SetupFormProps> = ({ onDone, onCancel }) => {
  const [setup, setSetup] = useState<{ qrCode: string; manualEntryKey: string } | null>(null);
  const [code, setCode] = useState('');
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  if (backupCodes) {
    return (
      <div style={cardStyle}>
        <h2 style={headingStyle}>Save your backup codes</h2>
        <p style={{ margin: '0 0 12px' }}>
          Two-step sign-in is on. Each code below works once if you lose your phone. They are shown
          only now, so store them somewhere safe.
        </p>
        <ul
          style={{
            ...codeStyle,
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 8,
            margin: '0 0 16px',
            padding: 14,
            listStyle: 'none',
            borderRadius: 10,
            border: '1px solid var(--aiims-border-card)',
          }}
        >
          {backupCodes.map((backupCode) => (
            <li key={backupCode}>{backupCode}</li>
          ))}
        </ul>
        <Button variant="primary" onClick={onDone}>
          I have saved these codes
        </Button>
      </div>
    );
  }

  return (
    <div style={cardStyle}>
      <h2 style={headingStyle}>Set up two-step sign-in</h2>
      <InlineAlert message={error} style={{ marginBottom: 12 }} />
      {!setup ? (
        <>
          <p style={{ margin: '0 0 16px' }}>
            Staff accounts can see learner data. After setup you will sign in with your password and
            a 6-digit code from an authenticator app such as Google Authenticator or Microsoft
            Authenticator.
          </p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <Button
              variant="primary"
              disabled={busy}
              onClick={() => run(async () => setSetup(await apiClient.totpInitiateSetup()))}
            >
              {busy ? 'Preparing...' : 'Start setup'}
            </Button>
            {onCancel && (
              <Button variant="secondary" onClick={onCancel}>
                Not now
              </Button>
            )}
          </div>
        </>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!/^\d{6}$/.test(code)) {
              setError('Enter the 6-digit code from your authenticator app.');
              return;
            }
            void run(async () =>
              setBackupCodes((await apiClient.totpVerifySetup(code)).backupCodes)
            );
          }}
        >
          <p style={{ margin: '0 0 12px' }}>1. Scan this code with your authenticator app.</p>
          <img
            src={setup.qrCode}
            alt="QR code for your authenticator app"
            width={180}
            height={180}
            style={{ display: 'block', margin: '0 auto 12px', borderRadius: 8 }}
          />
          <p style={{ margin: '0 0 16px', fontSize: 13 }}>
            Cannot scan it? Enter this key: <span style={codeStyle}>{setup.manualEntryKey}</span>
          </p>
          <label htmlFor="staff-two-step-code" style={{ display: 'block', marginBottom: 6 }}>
            2. Enter the 6-digit code it shows.
          </label>
          <input
            id="staff-two-step-code"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            style={{
              ...codeStyle,
              width: '100%',
              boxSizing: 'border-box',
              marginBottom: 16,
              padding: '10px 12px',
              fontSize: 18,
              letterSpacing: 4,
              borderRadius: 10,
              border: '1px solid var(--aiims-input-border)',
              backgroundColor: 'var(--aiims-input-bg)',
              color: 'var(--aiims-input-text)',
            }}
          />
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? 'Checking...' : 'Turn on two-step sign-in'}
            </Button>
            {onCancel && (
              <Button variant="secondary" disabled={busy} onClick={onCancel}>
                Cancel
              </Button>
            )}
          </div>
        </form>
      )}
    </div>
  );
};

/** Whole-page step for staff who must turn on two-step sign-in before using the portal. */
export const StaffTwoStepRequiredScreen: React.FC = () => {
  const { logout } = useLearner();
  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 14,
        padding: 16,
        boxSizing: 'border-box',
        backgroundColor: 'var(--aiims-bg-page)',
      }}
    >
      {/* The session is read again so the portal opens with the new status */}
      <TwoStepSetupForm onDone={() => window.location.reload()} />
      <Button variant="secondary" size="sm" onClick={() => logout()}>
        Sign Out
      </Button>
    </div>
  );
};

/** Reminder inside the staff portals while two-step sign-in is off. */
export const StaffTwoStepNotice: React.FC = () => {
  const { state } = useLearner();
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);

  if (done || state.profile?.twoStepVerification?.enabled !== false) return null;

  return (
    <>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
          margin: '0 0 16px',
          padding: '10px 14px',
          borderRadius: 12,
          border: '1px solid var(--aiims-tint-amber-border)',
          backgroundColor: 'var(--aiims-tint-amber-bg)',
          color: 'var(--aiims-tint-amber-text)',
          fontSize: 13.5,
          fontWeight: 600,
        }}
      >
        <ShieldCheck size={18} style={{ flexShrink: 0 }} />
        <span style={{ flex: '1 1 240px' }}>
          Two-step sign-in is off. Turn it on to protect this staff account.
        </span>
        <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
          Set up
        </Button>
      </div>
      {open && (
        <ModalOverlay
          label="Set up two-step sign-in"
          closeOnBackdrop={false}
          onClose={() => setOpen(false)}
        >
          <TwoStepSetupForm
            onCancel={() => setOpen(false)}
            onDone={() => {
              setDone(true);
              setOpen(false);
            }}
          />
        </ModalOverlay>
      )}
    </>
  );
};
