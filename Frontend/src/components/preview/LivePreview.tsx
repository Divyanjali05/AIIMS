import React, { useState, useEffect, useRef } from 'react';
import { Loader2, AlertCircle, RefreshCw, Smartphone, Tablet, Monitor } from 'lucide-react';
import { ViewportMode } from './PreviewToolbar';

export interface LivePreviewProps {
  htmlContent: string;
  viewport: ViewportMode;
  refreshKey: number;
  height?: string | number;
  onRefresh?: () => void;
}

export const LIVE_PREVIEW_SANDBOX_POLICY = 'allow-scripts allow-modals allow-forms';

export const LivePreview: React.FC<LivePreviewProps> = ({
  htmlContent,
  viewport,
  refreshKey,
  height = '520px',
  onRefresh,
}) => {
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [hasError, setHasError] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  // Reset loading state whenever content or refreshKey changes
  useEffect(() => {
    setIsLoading(true);
    setHasError(false);
    setErrorMessage(null);

    // Timeout safety fallback in case iframe load event is suppressed
    const timer = setTimeout(() => {
      setIsLoading(false);
    }, 1500);

    return () => clearTimeout(timer);
  }, [htmlContent, refreshKey]);

  const handleIframeLoad = () => {
    setIsLoading(false);
    try {
      // Basic check if iframe loaded content safely
      if (iframeRef.current) {
        setHasError(false);
      }
    } catch {
      // In cross-origin/sandbox mode, accessing contentWindow will naturally throw for security; this is normal and safe
      setHasError(false);
    }
  };

  const handleIframeError = () => {
    setIsLoading(false);
    setHasError(true);
    setErrorMessage('The sandbox encountered an error rendering the generated website.');
  };

  // Viewport width styling
  const getViewportWidth = (): string => {
    switch (viewport) {
      case 'mobile':
        return '375px';
      case 'tablet':
        return '768px';
      case 'desktop':
      default:
        return '100%';
    }
  };

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        minHeight: typeof height === 'number' ? `${height}px` : height,
        height: typeof height === 'number' ? `${height}px` : height,
        backgroundColor: viewport === 'desktop' ? '#ffffff' : '#f1f5f9',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        transition: 'background-color 0.2s ease',
      }}
    >
      {/* Loading Overlay */}
      {isLoading && (
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(255, 255, 255, 0.88)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '10px',
            zIndex: 10,
            backdropFilter: 'blur(2px)',
          }}
        >
          <Loader2 size={28} className="aiims-spin" color="#6366f1" />
          <span style={{ fontSize: '13px', fontWeight: 600, color: '#475569' }}>
            Rendering interactive website preview...
          </span>
        </div>
      )}

      {/* Error Fallback Screen */}
      {hasError ? (
        <div
          style={{
            padding: '32px 24px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '12px',
            textAlign: 'center',
            maxWidth: '460px',
          }}
        >
          <div
            style={{
              width: '44px',
              height: '44px',
              borderRadius: '50%',
              backgroundColor: '#fef2f2',
              color: '#dc2626',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <AlertCircle size={22} />
          </div>
          <h4 style={{ fontSize: '16px', fontWeight: 700, margin: 0, color: '#0f172a' }}>
            Preview Render Failed
          </h4>
          <p style={{ fontSize: '13px', color: '#64748b', margin: 0, lineHeight: 1.5 }}>
            {errorMessage || 'Unable to render the website layout in the sandboxed frame.'}
          </p>
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              style={{
                marginTop: '8px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '7px 14px',
                borderRadius: '8px',
                backgroundColor: '#6366f1',
                color: '#ffffff',
                border: 'none',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <RefreshCw size={14} />
              <span>Retry Render</span>
            </button>
          )}
        </div>
      ) : (
        /* Responsive Viewport Frame */
        <div
          style={{
            width: getViewportWidth(),
            height: '100%',
            maxWidth: '100%',
            backgroundColor: '#ffffff',
            boxShadow:
              viewport !== 'desktop'
                ? '0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)'
                : 'none',
            borderLeft: viewport !== 'desktop' ? '1px solid #cbd5e1' : 'none',
            borderRight: viewport !== 'desktop' ? '1px solid #cbd5e1' : 'none',
            borderRadius: viewport !== 'desktop' ? '8px' : '0',
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            transition: 'width 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
            position: 'relative',
          }}
        >
          {/* Device header bar for Tablet & Mobile simulation */}
          {viewport !== 'desktop' && (
            <div
              style={{
                height: '24px',
                backgroundColor: '#f8fafc',
                borderBottom: '1px solid #e2e8f0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                fontSize: '10.5px',
                fontWeight: 600,
                color: '#94a3b8',
                userSelect: 'none',
              }}
            >
              {viewport === 'mobile' ? (
                <>
                  <Smartphone size={11} />
                  <span>Mobile Viewport (375 × 667)</span>
                </>
              ) : (
                <>
                  <Tablet size={11} />
                  <span>Tablet Viewport (768 × 1024)</span>
                </>
              )}
            </div>
          )}

          {/* Sandboxed iframe */}
          <iframe
            key={`preview-${refreshKey}`}
            ref={iframeRef}
            srcDoc={htmlContent}
            title="AIIMS Clarity Live Website Preview"
            sandbox={LIVE_PREVIEW_SANDBOX_POLICY}
            referrerPolicy="no-referrer"
            onLoad={handleIframeLoad}
            onError={handleIframeError}
            style={{
              width: '100%',
              height: '100%',
              flex: 1,
              border: 'none',
              backgroundColor: '#ffffff',
            }}
          />
        </div>
      )}
    </div>
  );
};
