import React, { useState, useEffect, useCallback } from 'react';
import { Maximize2, X, ZoomIn, ZoomOut, Code, Eye, ExternalLink } from 'lucide-react';
import { FocusVisualReference } from '../../data/focusCurriculumData';

interface FocusVisualReferenceLightboxProps {
  visualReference: FocusVisualReference;
}

export const FocusVisualReferenceLightbox: React.FC<FocusVisualReferenceLightboxProps> = ({
  visualReference,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [imageFailed, setImageFailed] = useState(false);

  const handleOpen = () => {
    setIsOpen(true);
    setZoomLevel(1);
  };

  const handleClose = useCallback(() => {
    setIsOpen(false);
    setZoomLevel(1);
  }, []);

  // Listen for Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        handleClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, handleClose]);

  return (
    <>
      {/* Aspect-Ratio Bounded Preview Card */}
      <div
        style={{
          border: '1px solid #e2e8f0',
          borderRadius: '12px',
          overflow: 'hidden',
          backgroundColor: '#ffffff',
          boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
        }}
      >
        <div
          onClick={handleOpen}
          style={{
            position: 'relative',
            cursor: 'pointer',
            height: '240px',
            backgroundColor: '#0f172a',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
          }}
        >
          {!imageFailed && visualReference.imageUrl ? (
            <img
              src={visualReference.imageUrl}
              alt={visualReference.title}
              onError={() => setImageFailed(true)}
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                opacity: 0.85,
                transition: 'transform 0.3s ease, opacity 0.3s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'scale(1.03)';
                e.currentTarget.style.opacity = '1';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'scale(1)';
                e.currentTarget.style.opacity = '0.85';
              }}
            />
          ) : (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '8px',
                color: '#94a3b8',
                padding: '20px',
                textAlign: 'center',
              }}
            >
              <Code size={36} color="#64748b" />
              <div style={{ fontSize: '13px', fontWeight: 600, color: '#f8fafc' }}>
                {visualReference.fallbackSvgTitle}
              </div>
            </div>
          )}

          {/* Hover Overlay Pill */}
          <div
            style={{
              position: 'absolute',
              bottom: '12px',
              right: '12px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              backgroundColor: 'rgba(15, 23, 42, 0.85)',
              color: '#ffffff',
              padding: '6px 12px',
              borderRadius: '20px',
              fontSize: '12px',
              fontWeight: 700,
              backdropFilter: 'blur(4px)',
            }}
          >
            <Maximize2 size={13} />
            <span>Click to Enlarge</span>
          </div>
        </div>

        {/* Caption & Reference Code if present */}
        <div
          style={{
            padding: '14px 18px',
            backgroundColor: '#f8fafc',
            borderTop: '1px solid #e2e8f0',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '4px',
            }}
          >
            <h4 style={{ margin: 0, fontSize: '13.5px', fontWeight: 800, color: '#0f172a' }}>
              {visualReference.title}
            </h4>
            <span
              style={{
                fontSize: '11px',
                fontWeight: 700,
                color: '#64748b',
                backgroundColor: '#f1f5f9',
                padding: '2px 7px',
                borderRadius: '4px',
                textTransform: 'uppercase',
              }}
            >
              {visualReference.category}
            </span>
          </div>

          <p style={{ margin: 0, fontSize: '12px', color: '#64748b', fontStyle: 'italic' }}>
            {visualReference.caption}
          </p>

          {visualReference.referenceSnippet && (
            <div
              style={{
                marginTop: '10px',
                padding: '8px 12px',
                borderRadius: '6px',
                backgroundColor: '#0f172a',
                color: '#38bdf8',
                fontFamily: 'monospace',
                fontSize: '11.5px',
                whiteSpace: 'pre-wrap',
                overflowX: 'auto',
              }}
            >
              {visualReference.referenceSnippet}
            </div>
          )}
        </div>
      </div>

      {/* FULL-SCREEN LIGHTBOX MODAL */}
      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 99999,
            backgroundColor: 'rgba(15, 23, 42, 0.95)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {/* Top Control Bar */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '14px 24px',
              borderBottom: '1px solid rgba(255, 255, 255, 0.1)',
              color: '#ffffff',
            }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>
                {visualReference.title}
              </h3>
              <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#94a3b8' }}>
                {visualReference.caption}
              </p>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  backgroundColor: 'rgba(255, 255, 255, 0.1)',
                  borderRadius: '8px',
                  padding: '2px',
                }}
              >
                <button
                  type="button"
                  title="Zoom Out"
                  onClick={() => setZoomLevel((z) => Math.max(0.6, z - 0.2))}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#ffffff',
                    padding: '6px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                  }}
                >
                  <ZoomOut size={16} />
                </button>
                <span style={{ fontSize: '12px', fontWeight: 700, padding: '0 6px' }}>
                  {Math.round(zoomLevel * 100)}%
                </span>
                <button
                  type="button"
                  title="Zoom In"
                  onClick={() => setZoomLevel((z) => Math.min(2.5, z + 0.2))}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#ffffff',
                    padding: '6px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                  }}
                >
                  <ZoomIn size={16} />
                </button>
              </div>

              <button
                type="button"
                onClick={handleClose}
                title="Close (Esc)"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  backgroundColor: '#ef4444',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '8px',
                  padding: '6px 12px',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <X size={16} />
                <span>Close (Esc)</span>
              </button>
            </div>
          </div>

          {/* Modal Image Body */}
          <div
            style={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '24px',
              overflow: 'auto',
            }}
          >
            {!imageFailed && visualReference.imageUrl ? (
              <img
                src={visualReference.imageUrl}
                alt={visualReference.title}
                style={{
                  maxWidth: '92%',
                  maxHeight: '85vh',
                  objectFit: 'contain',
                  borderRadius: '8px',
                  boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)',
                  transform: `scale(${zoomLevel})`,
                  transition: 'transform 0.15s ease',
                }}
              />
            ) : (
              <div
                style={{
                  backgroundColor: '#1e293b',
                  borderRadius: '12px',
                  padding: '40px',
                  maxWidth: '700px',
                  width: '100%',
                  textAlign: 'center',
                  color: '#ffffff',
                }}
              >
                <Code size={48} color="#38bdf8" style={{ marginBottom: '16px' }} />
                <h4 style={{ margin: '0 0 10px', fontSize: '18px' }}>
                  {visualReference.fallbackSvgTitle}
                </h4>
                <p style={{ margin: 0, fontSize: '13px', color: '#94a3b8' }}>
                  {visualReference.caption}
                </p>
                {visualReference.referenceSnippet && (
                  <pre
                    style={{
                      marginTop: '20px',
                      padding: '16px',
                      borderRadius: '8px',
                      backgroundColor: '#0f172a',
                      color: '#38bdf8',
                      fontFamily: 'monospace',
                      fontSize: '13px',
                      textAlign: 'left',
                      overflowX: 'auto',
                    }}
                  >
                    {visualReference.referenceSnippet}
                  </pre>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};
