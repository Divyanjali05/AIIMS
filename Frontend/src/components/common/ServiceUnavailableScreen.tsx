import React, { useEffect } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from './Button';

/** How often the app asks the server again while it is unavailable. */
export const SERVICE_RETRY_INTERVAL_MS = 15000;

interface ServiceUnavailableScreenProps {
  onRetry: () => void;
}

/**
 * Shown when the server answers that it is temporarily unavailable. Before, an outage looked like
 * an expired session and learners saw the sign-in page with no explanation.
 */
export const ServiceUnavailableScreen: React.FC<ServiceUnavailableScreenProps> = ({ onRetry }) => {
  useEffect(() => {
    const timer = window.setInterval(onRetry, SERVICE_RETRY_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [onRetry]);

  return (
    <main
      role="alert"
      aria-live="assertive"
      style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '14px',
        padding: '24px',
        textAlign: 'center',
        backgroundColor: 'var(--aiims-bg-page)',
        color: 'var(--aiims-text-primary)',
      }}
    >
      <h1 style={{ margin: 0, fontSize: '24px', fontWeight: 700 }}>
        AIIMS is temporarily unavailable
      </h1>
      <p
        style={{
          margin: 0,
          maxWidth: '440px',
          fontSize: '14px',
          lineHeight: 1.6,
          color: 'var(--aiims-text-secondary)',
        }}
      >
        Our server could not be reached just now. You are still signed in and your saved work is
        safe. We will try again automatically.
      </p>
      <Button variant="primary" icon={<RefreshCw size={16} />} onClick={onRetry}>
        Try again
      </Button>
    </main>
  );
};
