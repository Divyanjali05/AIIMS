import React from 'react';
import { ArrowLeft, LogIn, SearchX } from 'lucide-react';
import { AiimsLogo } from '../../components/common/AiimsLogo';
import { usePageTitle } from '../../utils/pageTitle';

interface NotFoundScreenProps {
  /** Navigate to the public landing page (or the learner home when signed in). */
  onGoHome: () => void;
  /** Navigate to Sign In. Omit when the user is already signed in. */
  onSignIn?: () => void;
  /** Render inside the signed-in app shell, which already provides the logo and page landmark. */
  embedded?: boolean;
  /** Label of the main button. */
  homeLabel?: string;
}

/** In-app "Page not found" view for unknown routes (QA BUG-008). */
export const NotFoundScreen: React.FC<NotFoundScreenProps> = ({
  onGoHome,
  onSignIn,
  embedded = false,
  homeLabel = 'Go to Home',
}) => {
  usePageTitle('Page Not Found');
  const requestedPath = typeof window !== 'undefined' ? window.location.pathname : '';

  const buttonBase: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '8px',
    padding: '11px 20px',
    borderRadius: '12px',
    fontSize: '14px',
    fontWeight: 700,
    cursor: 'pointer',
    fontFamily: 'inherit',
  };

  const Container = embedded ? 'div' : 'main';

  return (
    <Container
      style={{
        minHeight: embedded ? '60vh' : '100vh',
        width: '100%',
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '32px 16px',
        backgroundColor: embedded ? 'transparent' : 'var(--aiims-bg-page, #F8F9FE)',
        color: 'var(--aiims-text-primary, #0F172A)',
        fontFamily: "'Plus Jakarta Sans', 'Inter', -apple-system, sans-serif",
        textAlign: 'center',
      }}
    >
      {!embedded && (
        <div style={{ marginBottom: '28px', cursor: 'pointer' }} onClick={onGoHome}>
          <AiimsLogo size="lg" showWordmark={true} />
        </div>
      )}
      <div
        style={{
          maxWidth: '440px',
          width: '100%',
          background: 'var(--aiims-bg-card, #ffffff)',
          border: '1px solid var(--aiims-border-card, #E2E8F0)',
          borderRadius: '20px',
          padding: '32px 24px',
          boxSizing: 'border-box',
          boxShadow: 'var(--aiims-shadow-card, 0 2px 8px rgba(0,0,0,0.06))',
        }}
      >
        <SearchX size={40} style={{ color: 'var(--aiims-primary, #5B4BFF)' }} aria-hidden="true" />
        <h1 style={{ margin: '14px 0 8px', fontSize: '24px', fontWeight: 800 }}>Page not found</h1>
        <p
          style={{
            margin: '0 0 24px',
            fontSize: '14px',
            lineHeight: 1.6,
            color: 'var(--aiims-text-secondary, #64748B)',
            wordBreak: 'break-word',
          }}
        >
          We couldn&apos;t find <code>{requestedPath}</code>. Check the address or use{' '}
          {onSignIn ? 'one of the buttons' : 'the button'} below.
        </p>
        <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={onGoHome}
            style={{
              ...buttonBase,
              background: 'var(--aiims-primary, #5B4BFF)',
              color: '#ffffff',
              border: 'none',
            }}
          >
            <ArrowLeft size={16} /> {homeLabel}
          </button>
          {onSignIn && (
            <button
              type="button"
              onClick={onSignIn}
              style={{
                ...buttonBase,
                background: 'transparent',
                color: 'var(--aiims-text-primary, #0F172A)',
                border: '1.5px solid var(--aiims-border-card, #E2E8F0)',
              }}
            >
              <LogIn size={16} /> Sign In
            </button>
          )}
        </div>
      </div>
    </Container>
  );
};

export default NotFoundScreen;
