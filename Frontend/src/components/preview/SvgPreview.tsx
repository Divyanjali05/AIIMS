import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Copy, Check, Eye, Code2, ZoomIn, ZoomOut, RotateCcw, AlertCircle } from 'lucide-react';
import { sanitizeSvgContent, buildSandboxedSvgSrcDoc } from '../../utils/svgSanitizer';

export interface SvgPreviewProps {
  svgContent: string;
  height?: string | number;
  modelUsed?: string;
}

export const SvgPreview: React.FC<SvgPreviewProps> = ({
  svgContent,
  height = '520px',
  modelUsed = 'AIIMS Vector Canvas',
}) => {
  const [activeTab, setActiveTab] = useState<'preview' | 'code'>('preview');
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [isCopied, setIsCopied] = useState<boolean>(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const copyFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyFeedbackTimerRef.current) {
        clearTimeout(copyFeedbackTimerRef.current);
      }
    };
  }, []);

  // Sanitize SVG markup strictly before rendering in an isolated sandboxed iframe
  const sanitizedResult = useMemo(() => sanitizeSvgContent(svgContent || ''), [svgContent]);
  const cleanSvg = sanitizedResult.svg;
  const sandboxedSrcDoc = useMemo(
    () => (cleanSvg ? buildSandboxedSvgSrcDoc(cleanSvg, zoomLevel) : ''),
    [cleanSvg, zoomLevel]
  );

  const scheduleClearCopyFeedback = () => {
    if (copyFeedbackTimerRef.current) {
      clearTimeout(copyFeedbackTimerRef.current);
    }
    copyFeedbackTimerRef.current = setTimeout(() => {
      setIsCopied(false);
      setCopyError(null);
    }, 3000);
  };

  const handleCopy = () => {
    if (!cleanSvg) return;
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
      setIsCopied(false);
      setCopyError('Clipboard access is unavailable in this browser. Copy SVG source manually.');
      scheduleClearCopyFeedback();
      return;
    }

    navigator.clipboard
      .writeText(cleanSvg)
      .then(() => {
        setCopyError(null);
        setIsCopied(true);
        scheduleClearCopyFeedback();
      })
      .catch((err) => {
        console.warn('Failed to copy SVG to clipboard:', err);
        setIsCopied(false);
        setCopyError(
          'Unable to copy SVG to clipboard. Check browser permissions or copy manually.'
        );
        scheduleClearCopyFeedback();
      });
  };

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        minHeight: typeof height === 'number' ? `${height}px` : height,
        backgroundColor: '#ffffff',
        borderRadius: '0 0 10px 10px',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* Top Floating Controls */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '8px 14px',
          backgroundColor: '#f8fafc',
          borderBottom: '1px solid #e2e8f0',
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            backgroundColor: '#e2e8f0',
            padding: '2px',
            borderRadius: '6px',
          }}
        >
          <button
            type="button"
            onClick={() => setActiveTab('preview')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              padding: '4px 10px',
              borderRadius: '4px',
              fontSize: '12px',
              fontWeight: 700,
              border: 'none',
              cursor: 'pointer',
              backgroundColor: activeTab === 'preview' ? '#ffffff' : 'transparent',
              color: activeTab === 'preview' ? '#4f46e5' : '#64748b',
              boxShadow: activeTab === 'preview' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
            }}
          >
            <Eye size={13} />
            <span>Vector View</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('code')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              padding: '4px 10px',
              borderRadius: '4px',
              fontSize: '12px',
              fontWeight: 700,
              border: 'none',
              cursor: 'pointer',
              backgroundColor: activeTab === 'code' ? '#ffffff' : 'transparent',
              color: activeTab === 'code' ? '#4f46e5' : '#64748b',
              boxShadow: activeTab === 'code' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
            }}
          >
            <Code2 size={13} />
            <span>SVG Source</span>
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {activeTab === 'preview' && (
            <>
              <button
                type="button"
                onClick={() => setZoomLevel((z) => Math.min(z + 0.2, 2.5))}
                title="Zoom In"
                style={{
                  background: 'none',
                  border: '1px solid #cbd5e1',
                  borderRadius: '4px',
                  padding: '4px 6px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                }}
              >
                <ZoomIn size={13} color="#475569" />
              </button>
              <button
                type="button"
                onClick={() => setZoomLevel((z) => Math.max(z - 0.2, 0.4))}
                title="Zoom Out"
                style={{
                  background: 'none',
                  border: '1px solid #cbd5e1',
                  borderRadius: '4px',
                  padding: '4px 6px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                }}
              >
                <ZoomOut size={13} color="#475569" />
              </button>
              {zoomLevel !== 1 && (
                <button
                  type="button"
                  onClick={() => setZoomLevel(1)}
                  title="Reset Zoom"
                  style={{
                    background: 'none',
                    border: '1px solid #cbd5e1',
                    borderRadius: '4px',
                    padding: '4px 6px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                  }}
                >
                  <RotateCcw size={13} color="#6366f1" />
                </button>
              )}
            </>
          )}

          <button
            type="button"
            onClick={handleCopy}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              padding: '4px 10px',
              borderRadius: '6px',
              border: '1px solid #cbd5e1',
              backgroundColor: '#ffffff',
              color: isCopied ? '#059669' : '#475569',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {isCopied ? <Check size={12} /> : <Copy size={12} />}
            <span>{isCopied ? 'Copied' : 'Copy SVG'}</span>
          </button>
        </div>
      </div>

      {/* Main View Area */}
      {copyError && (
        <div
          role="alert"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '6px 14px',
            backgroundColor: '#fef2f2',
            borderBottom: '1px solid #fecaca',
            color: '#991b1b',
            fontSize: '12px',
            fontWeight: 500,
          }}
        >
          <AlertCircle size={13} color="#dc2626" />
          <span>{copyError}</span>
        </div>
      )}
      <div
        style={{
          flex: 1,
          overflow: 'auto',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
        }}
      >
        {activeTab === 'preview' ? (
          cleanSvg ? (
            <iframe
              title="Sandboxed SVG Vector Preview"
              sandbox=""
              referrerPolicy="no-referrer"
              srcDoc={sandboxedSrcDoc}
              style={{
                width: '100%',
                height: '100%',
                minHeight: '380px',
                border: 'none',
                borderRadius: '6px',
                backgroundColor: '#ffffff',
              }}
            />
          ) : (
            <div style={{ textAlign: 'center', color: '#64748b', padding: '24px' }}>
              <AlertCircle size={28} color="#dc2626" style={{ margin: '0 auto 8px' }} />
              <p style={{ margin: 0, fontSize: '13px', fontWeight: 600 }}>
                Unable to render SVG preview safely (invalid or unsupported SVG markup).
              </p>
            </div>
          )
        ) : (
          <pre
            style={{
              margin: 0,
              width: '100%',
              height: '100%',
              backgroundColor: '#0f172a',
              color: '#f8fafc',
              padding: '16px',
              fontFamily: 'ui-monospace, monospace',
              fontSize: '12.5px',
              lineHeight: 1.5,
              borderRadius: '6px',
              overflow: 'auto',
            }}
          >
            {cleanSvg}
          </pre>
        )}
      </div>

      {/* Footer info bar */}
      <div
        style={{
          padding: '6px 14px',
          backgroundColor: '#f8fafc',
          borderTop: '1px solid #e2e8f0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: '11.5px',
          color: '#64748b',
        }}
      >
        <span>Vector Output Format: SVG</span>
        <span>{modelUsed}</span>
      </div>
    </div>
  );
};
