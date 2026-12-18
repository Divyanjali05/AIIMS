import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { Button } from '../common/Button';

interface StaffLoadErrorProps {
  message: string;
  onRetry: () => void;
  loading: boolean;
  /** True when earlier data is still shown below the message. */
  stale?: boolean;
}

/** Shown in place of content that could not be loaded, or above older content still on screen. */
export const StaffLoadError: React.FC<StaffLoadErrorProps> = ({
  message,
  onRetry,
  loading,
  stale = false,
}) => (
  <div
    role="alert"
    style={{
      display: 'flex',
      flexDirection: stale ? 'row' : 'column',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: stale ? 'space-between' : 'center',
      gap: '10px',
      padding: stale ? '10px 14px' : '32px 20px',
      textAlign: stale ? 'left' : 'center',
      fontSize: '13px',
      fontWeight: 600,
      color: stale
        ? 'var(--aiims-token-sunshine-text, #b45309)'
        : 'var(--aiims-text-secondary, #64748b)',
      ...(stale
        ? {
            backgroundColor: 'var(--aiims-token-sunshine-bg, #fffbeb)',
            border: '1px solid var(--aiims-token-sunshine-border, #fde68a)',
            borderRadius: '8px',
          }
        : {}),
    }}
  >
    {!stale && (
      <AlertCircle size={26} color="var(--aiims-token-coral-accent, #dc2626)" aria-hidden="true" />
    )}
    <span style={{ flex: stale ? '1 1 220px' : undefined }}>
      {message}
      {stale && ' The information below may be out of date.'}
    </span>
    <Button
      variant="outline"
      size="sm"
      onClick={onRetry}
      disabled={loading}
      icon={<RefreshCw size={13} className={loading ? 'aiims-spin' : ''} />}
    >
      Retry
    </Button>
  </div>
);
