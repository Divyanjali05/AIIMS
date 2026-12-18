import React, { useState } from 'react';
import {
  ZoomIn,
  ZoomOut,
  RotateCcw,
  ExternalLink,
  Copy,
  Check,
  Maximize2,
  Minimize2,
  Image as ImageIcon,
  Sparkles,
} from 'lucide-react';
import { sanitizeExternalNavigationUrl, sanitizeImageSrc } from '../../utils/urlSecurity';

export interface ImagePreviewProps {
  imageUrl: string;
  altText?: string;
  caption?: string;
  height?: string | number;
  aspectRatio?: string;
  modelUsed?: string;
}

export const ImagePreview: React.FC<ImagePreviewProps> = ({
  imageUrl,
  altText = 'AI Generated Visual Output',
  caption,
  height = '520px',
  aspectRatio = '16:9',
  modelUsed = 'Google Imagen 3 (Image Generation)',
}) => {
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [isCopied, setIsCopied] = useState<boolean>(false);
  const [isLightbox, setIsLightbox] = useState<boolean>(false);
  const [imageLoaded, setImageLoaded] = useState<boolean>(false);
  const [imageError, setImageError] = useState<boolean>(false);

  const safeImageSrc = sanitizeImageSrc(imageUrl);
  const safeExternalUrl = sanitizeExternalNavigationUrl(imageUrl);

  const handleZoomIn = () => setZoomLevel((prev) => Math.min(prev + 0.25, 2.5));
  const handleZoomOut = () => setZoomLevel((prev) => Math.max(prev - 0.25, 0.5));
  const handleResetZoom = () => setZoomLevel(1);

  const handleCopyUrl = () => {
    if (!safeImageSrc) return;
    navigator.clipboard.writeText(safeImageSrc).then(() => {
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2000);
    });
  };

  const handleOpenInNewTab = () => {
    if (!safeExternalUrl) return;
    window.open(safeExternalUrl, '_blank', 'noopener,noreferrer');
  };

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        minHeight: typeof height === 'number' ? `${height}px` : height,
        backgroundColor: '#090d16',
        borderRadius: '0 0 10px 10px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      {/* Top Floating Image Control Toolbar */}
      <div
        style={{
          position: 'absolute',
          top: '12px',
          right: '14px',
          zIndex: 10,
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          backgroundColor: 'rgba(15, 23, 42, 0.75)',
          backdropFilter: 'blur(8px)',
          padding: '4px 8px',
          borderRadius: '8px',
          border: '1px solid rgba(255, 255, 255, 0.1)',
        }}
      >
        <button
          type="button"
          onClick={handleZoomIn}
          title="Zoom In"
          style={{
            background: 'none',
            border: 'none',
            color: '#e2e8f0',
            cursor: 'pointer',
            padding: '4px',
            borderRadius: '4px',
            display: 'flex',
            alignItems: 'center',
          }}
        >
          <ZoomIn size={15} />
        </button>
        <button
          type="button"
          onClick={handleZoomOut}
          title="Zoom Out"
          style={{
            background: 'none',
            border: 'none',
            color: '#e2e8f0',
            cursor: 'pointer',
            padding: '4px',
            borderRadius: '4px',
            display: 'flex',
            alignItems: 'center',
          }}
        >
          <ZoomOut size={15} />
        </button>
        {zoomLevel !== 1 && (
          <button
            type="button"
            onClick={handleResetZoom}
            title="Reset Zoom"
            style={{
              background: 'none',
              border: 'none',
              color: '#38bdf8',
              cursor: 'pointer',
              padding: '4px',
              borderRadius: '4px',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <RotateCcw size={14} />
          </button>
        )}
        <div
          style={{ width: '1px', height: '16px', backgroundColor: 'rgba(255, 255, 255, 0.2)' }}
        />
        <button
          type="button"
          onClick={handleCopyUrl}
          title={isCopied ? 'Copied image URL' : 'Copy image link'}
          style={{
            background: 'none',
            border: 'none',
            color: isCopied ? '#34d399' : '#e2e8f0',
            cursor: 'pointer',
            padding: '4px',
            borderRadius: '4px',
            display: 'flex',
            alignItems: 'center',
          }}
        >
          {isCopied ? <Check size={14} /> : <Copy size={14} />}
        </button>
        {safeExternalUrl && (
          <button
            type="button"
            onClick={handleOpenInNewTab}
            title="Open in new tab"
            style={{
              background: 'none',
              border: 'none',
              color: '#e2e8f0',
              cursor: 'pointer',
              padding: '4px',
              borderRadius: '4px',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <ExternalLink size={14} />
          </button>
        )}
        <button
          type="button"
          onClick={() => setIsLightbox(!isLightbox)}
          title={isLightbox ? 'Exit Lightbox' : 'Fullscreen Lightbox'}
          style={{
            background: 'none',
            border: 'none',
            color: '#e2e8f0',
            cursor: 'pointer',
            padding: '4px',
            borderRadius: '4px',
            display: 'flex',
            alignItems: 'center',
          }}
        >
          {isLightbox ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
        </button>
      </div>

      {/* Main Image Rendering Container */}
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
          boxSizing: 'border-box',
          overflow: 'auto',
        }}
      >
        {imageError || !safeImageSrc ? (
          <div style={{ textAlign: 'center', color: '#94a3b8' }}>
            <ImageIcon size={36} color="#64748b" style={{ margin: '0 auto 8px' }} />
            <p style={{ margin: 0, fontSize: '13px' }}>Image preview unavailable.</p>
          </div>
        ) : (
          <img
            src={safeImageSrc}
            alt={altText}
            onLoad={() => setImageLoaded(true)}
            onError={() => setImageError(true)}
            style={{
              maxWidth: '100%',
              maxHeight: '440px',
              borderRadius: '8px',
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5), 0 8px 10px -6px rgba(0, 0, 0, 0.5)',
              transform: `scale(${zoomLevel})`,
              transformOrigin: 'center center',
              transition: 'transform 0.2s ease',
              objectFit: 'contain',
              display: imageLoaded ? 'block' : 'none',
            }}
          />
        )}
      </div>

      {/* Bottom Metadata Bar */}
      <div
        style={{
          width: '100%',
          padding: '8px 16px',
          backgroundColor: 'rgba(15, 23, 42, 0.95)',
          borderTop: '1px solid rgba(255, 255, 255, 0.08)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '8px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Sparkles size={13} color="#818cf8" />
          <span style={{ fontSize: '12px', color: '#cbd5e1', fontWeight: 600 }}>{modelUsed}</span>
          <span
            style={{
              padding: '2px 7px',
              borderRadius: '4px',
              backgroundColor: 'rgba(99, 102, 241, 0.2)',
              color: '#a5b4fc',
              fontSize: '10.5px',
              fontWeight: 700,
            }}
          >
            {aspectRatio}
          </span>
          <span
            style={{
              padding: '2px 7px',
              borderRadius: '4px',
              backgroundColor: 'rgba(52, 211, 153, 0.15)',
              color: '#6ee7b7',
              fontSize: '10.5px',
              fontWeight: 700,
            }}
          >
            1200 × 800 HD
          </span>
        </div>

        {caption && (
          <span style={{ fontSize: '12px', color: '#94a3b8', fontStyle: 'italic' }}>{caption}</span>
        )}
      </div>

      {/* Lightbox Modal */}
      {isLightbox && safeImageSrc && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setIsLightbox(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 999999,
            backgroundColor: 'rgba(0, 0, 0, 0.92)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px',
          }}
        >
          <button
            type="button"
            onClick={() => setIsLightbox(false)}
            style={{
              position: 'absolute',
              top: '20px',
              right: '24px',
              background: 'none',
              border: 'none',
              color: '#ffffff',
              cursor: 'pointer',
              padding: '8px',
              fontSize: '14px',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <Minimize2 size={18} />
            <span>Close (Esc)</span>
          </button>
          <img
            src={safeImageSrc}
            alt={altText}
            onClick={(e) => e.stopPropagation()}
            style={{
              maxWidth: '90vw',
              maxHeight: '85vh',
              borderRadius: '8px',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.8)',
              objectFit: 'contain',
            }}
          />
        </div>
      )}
    </div>
  );
};
