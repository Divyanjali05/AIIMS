import React, { useState, useEffect, useCallback } from 'react';
import { Eye, X, ZoomIn, ZoomOut, Image as ImageIcon, AlertCircle } from 'lucide-react';
import { ClarityVisualReference } from '../../data/clarityCurriculumData';

interface VisualReferenceLightboxProps {
  reference: ClarityVisualReference;
  className?: string;
}

export const VisualReferenceLightbox: React.FC<VisualReferenceLightboxProps> = ({
  reference,
  className,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [imageLoaded, setImageLoaded] = useState(false);
  const [imageError, setImageError] = useState(false);

  // Close on Escape key
  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      setIsOpen(false);
      setZoomLevel(1);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      window.addEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'hidden';
    } else {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = '';
    }
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = '';
    };
  }, [isOpen, handleKeyDown]);

  const handleOpen = () => {
    setIsOpen(true);
    setZoomLevel(1);
  };

  const handleClose = () => {
    setIsOpen(false);
    setZoomLevel(1);
  };

  const handleZoomIn = (e: React.MouseEvent) => {
    e.stopPropagation();
    setZoomLevel((prev) => Math.min(2.5, prev + 0.25));
  };

  const handleZoomOut = (e: React.MouseEvent) => {
    e.stopPropagation();
    setZoomLevel((prev) => Math.max(0.75, prev - 0.25));
  };

  return (
    <div className={className} style={{ width: '100%' }}>
      {/* Visual Reference Container */}
      <div
        style={{
          border: '1px solid #e2e8f0',
          borderRadius: '12px',
          overflow: 'hidden',
          backgroundColor: '#ffffff',
          boxShadow: '0 1px 3px rgba(0, 0, 0, 0.05)',
          transition: 'all 0.2s ease',
        }}
      >
        {/* Inspiration Notice Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '10px 16px',
            backgroundColor: '#f8fafc',
            borderBottom: '1px solid #e2e8f0',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                fontSize: '11px',
                fontWeight: 800,
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
                color: '#6366f1',
                backgroundColor: '#ede9fe',
                padding: '2px 8px',
                borderRadius: '4px',
              }}
            >
              <ImageIcon size={12} />
              Visual Reference
            </span>
            <span
              style={{
                fontSize: '12px',
                fontWeight: 600,
                color: '#64748b',
              }}
            >
              Use this for inspiration, not as an answer to copy.
            </span>
          </div>

          <button
            type="button"
            onClick={handleOpen}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              fontSize: '11.5px',
              fontWeight: 700,
              color: '#4f46e5',
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              padding: '2px 6px',
              borderRadius: '4px',
            }}
          >
            <Eye size={13} />
            <span>Enlarge</span>
          </button>
        </div>

        {/* Thumbnail Preview Area */}
        <div
          onClick={handleOpen}
          style={{
            position: 'relative',
            width: '100%',
            height: '240px',
            backgroundColor: '#0f172a',
            cursor: 'pointer',
            overflow: 'hidden',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
          title="Click to open full-screen lightbox"
        >
          {!imageError ? (
            <>
              {!imageLoaded && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: '#f1f5f9',
                    color: '#64748b',
                    fontSize: '12px',
                  }}
                >
                  Loading visual reference...
                </div>
              )}
              <img
                src={reference.imageUrl}
                alt={reference.title}
                onLoad={() => setImageLoaded(true)}
                onError={() => setImageError(true)}
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  display: imageLoaded ? 'block' : 'none',
                  transition: 'transform 0.3s ease',
                }}
              />
            </>
          ) : (
            // Clean SVG Graphic Fallback
            <div
              style={{
                width: '100%',
                height: '100%',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: '#1e293b',
                color: '#94a3b8',
                padding: '20px',
                textAlign: 'center',
              }}
            >
              <div
                style={{
                  width: '48px',
                  height: '48px',
                  borderRadius: '12px',
                  backgroundColor: '#334155',
                  color: '#818cf8',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginBottom: '10px',
                }}
              >
                <ImageIcon size={24} />
              </div>
              <div style={{ fontSize: '13px', fontWeight: 700, color: '#f8fafc' }}>
                {reference.fallbackSvgTitle}
              </div>
              <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '4px' }}>
                Click to inspect visual reference specifications
              </div>
            </div>
          )}

          {/* Hover Overlay Hint */}
          <div
            style={{
              position: 'absolute',
              bottom: '10px',
              right: '10px',
              padding: '4px 10px',
              backgroundColor: 'rgba(15, 23, 42, 0.75)',
              backdropFilter: 'blur(4px)',
              borderRadius: '6px',
              color: '#ffffff',
              fontSize: '11px',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <ZoomIn size={12} />
            <span>Click to expand</span>
          </div>
        </div>

        {/* Caption Bar */}
        <div
          style={{
            padding: '10px 16px',
            backgroundColor: '#ffffff',
            borderTop: '1px solid #f1f5f9',
            display: 'flex',
            alignItems: 'baseline',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div>
            <div style={{ fontSize: '13px', fontWeight: 700, color: '#0f172a' }}>
              {reference.title}
            </div>
            <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px', lineHeight: 1.4 }}>
              {reference.caption}
            </div>
          </div>
        </div>
      </div>

      {/* FULL-SCREEN LIGHTBOX MODAL */}
      {isOpen && (
        <div
          onClick={handleClose}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 99999,
            backgroundColor: 'rgba(15, 23, 42, 0.88)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            padding: '20px',
            boxSizing: 'border-box',
          }}
        >
          {/* Lightbox Header Bar */}
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              backgroundColor: '#1e293b',
              padding: '12px 20px',
              borderRadius: '10px',
              color: '#ffffff',
              boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span
                  style={{
                    fontSize: '10.5px',
                    fontWeight: 800,
                    textTransform: 'uppercase',
                    color: '#818cf8',
                    backgroundColor: '#312e81',
                    padding: '2px 6px',
                    borderRadius: '4px',
                  }}
                >
                  Visual Inspiration Reference
                </span>
                <span style={{ fontSize: '14px', fontWeight: 700 }}>{reference.title}</span>
              </div>
              <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '2px' }}>
                Visual Reference – Use this for inspiration, not as an answer to copy.
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              {/* Zoom Controls */}
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  backgroundColor: '#0f172a',
                  borderRadius: '6px',
                  padding: '2px',
                  border: '1px solid #334155',
                }}
              >
                <button
                  type="button"
                  onClick={handleZoomOut}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#94a3b8',
                    cursor: 'pointer',
                    padding: '4px 8px',
                    borderRadius: '4px',
                  }}
                  title="Zoom Out"
                >
                  <ZoomOut size={15} />
                </button>
                <span
                  style={{ fontSize: '11px', color: '#f8fafc', padding: '0 6px', fontWeight: 700 }}
                >
                  {Math.round(zoomLevel * 100)}%
                </span>
                <button
                  type="button"
                  onClick={handleZoomIn}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#94a3b8',
                    cursor: 'pointer',
                    padding: '4px 8px',
                    borderRadius: '4px',
                  }}
                  title="Zoom In"
                >
                  <ZoomIn size={15} />
                </button>
              </div>

              {/* Close Button */}
              <button
                type="button"
                onClick={handleClose}
                style={{
                  backgroundColor: '#334155',
                  border: 'none',
                  color: '#ffffff',
                  width: '32px',
                  height: '32px',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'background 0.15s ease',
                }}
                title="Close Lightbox (Esc)"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          {/* Centered Image Display Area */}
          <div
            style={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'auto',
              padding: '20px',
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                transition: 'transform 0.2s ease',
                transform: `scale(${zoomLevel})`,
                maxWidth: '90vw',
                maxHeight: '75vh',
                boxShadow: '0 20px 40px rgba(0,0,0,0.5)',
                borderRadius: '8px',
                overflow: 'hidden',
              }}
            >
              {!imageError ? (
                <img
                  src={reference.imageUrl}
                  alt={reference.title}
                  style={{
                    maxWidth: '100%',
                    maxHeight: '75vh',
                    objectFit: 'contain',
                    display: 'block',
                  }}
                />
              ) : (
                <div
                  style={{
                    width: '600px',
                    height: '400px',
                    backgroundColor: '#1e293b',
                    color: '#f8fafc',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '30px',
                    textAlign: 'center',
                  }}
                >
                  <ImageIcon size={48} color="#818cf8" style={{ marginBottom: '16px' }} />
                  <h3 style={{ margin: '0 0 8px', fontSize: '18px' }}>
                    {reference.fallbackSvgTitle}
                  </h3>
                  <p
                    style={{
                      margin: 0,
                      fontSize: '13px',
                      color: '#94a3b8',
                      maxWidth: '420px',
                      lineHeight: 1.5,
                    }}
                  >
                    {reference.caption}
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Lightbox Footer Caption */}
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              textAlign: 'center',
              color: '#94a3b8',
              fontSize: '12px',
              padding: '8px 16px',
            }}
          >
            {reference.caption} · Press{' '}
            <kbd
              style={{
                backgroundColor: '#334155',
                color: '#ffffff',
                padding: '2px 6px',
                borderRadius: '4px',
              }}
            >
              Esc
            </kbd>{' '}
            to exit lightbox
          </div>
        </div>
      )}
    </div>
  );
};
