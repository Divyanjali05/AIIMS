import React from 'react';
import {
  Eye,
  Code2,
  Monitor,
  Tablet,
  Smartphone,
  RotateCw,
  ExternalLink,
  Copy,
  Check,
  Maximize2,
  Minimize2,
  Sparkles,
  Layers,
} from 'lucide-react';

export type ViewportMode = 'desktop' | 'tablet' | 'mobile';
export type ViewTab = 'preview' | 'code';

export interface PreviewToolbarProps {
  tab: ViewTab;
  onTabChange: (tab: ViewTab) => void;
  viewport: ViewportMode;
  onViewportChange: (viewport: ViewportMode) => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onRefresh: () => void;
  onOpenInNewTab?: () => void;
  onCopyCode: () => void;
  isCopied: boolean;
  modelUsed?: string;
  executionTimeMs?: number;
  outputType: 'image' | 'svg' | 'website' | 'code' | 'markdown' | 'text';
}

export const PreviewToolbar: React.FC<PreviewToolbarProps> = ({
  tab,
  onTabChange,
  viewport,
  onViewportChange,
  isFullscreen,
  onToggleFullscreen,
  onRefresh,
  onOpenInNewTab,
  onCopyCode,
  isCopied,
  modelUsed,
  executionTimeMs,
  outputType,
}) => {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '10px',
        padding: '10px 14px',
        backgroundColor: '#ffffff',
        borderBottom: '1px solid #e2e8f0',
        borderRadius: isFullscreen ? '0' : '10px 10px 0 0',
      }}
    >
      {/* LEFT: Mode Switcher (Preview vs Code) */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        {outputType === 'website' && (
          <div
            style={{
              display: 'inline-flex',
              backgroundColor: '#f1f5f9',
              padding: '3px',
              borderRadius: '8px',
              border: '1px solid #e2e8f0',
            }}
          >
            <button
              type="button"
              onClick={() => onTabChange('preview')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '5px 12px',
                borderRadius: '6px',
                fontSize: '12.5px',
                fontWeight: 700,
                border: 'none',
                cursor: 'pointer',
                backgroundColor: tab === 'preview' ? '#ffffff' : 'transparent',
                color: tab === 'preview' ? '#4338ca' : '#64748b',
                boxShadow: tab === 'preview' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                transition: 'all 0.15s ease',
              }}
              title="Interactive live website preview"
            >
              <Eye size={14} color={tab === 'preview' ? '#6366f1' : '#64748b'} />
              <span>Preview</span>
            </button>

            <button
              type="button"
              onClick={() => onTabChange('code')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '5px 12px',
                borderRadius: '6px',
                fontSize: '12.5px',
                fontWeight: 700,
                border: 'none',
                cursor: 'pointer',
                backgroundColor: tab === 'code' ? '#ffffff' : 'transparent',
                color: tab === 'code' ? '#4338ca' : '#64748b',
                boxShadow: tab === 'code' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                transition: 'all 0.15s ease',
              }}
              title="Inspect generated source code"
            >
              <Code2 size={14} color={tab === 'code' ? '#6366f1' : '#64748b'} />
              <span>Code</span>
            </button>
          </div>
        )}

        {outputType === 'website' && tab === 'preview' && (
          /* Viewport Size Controls */
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              backgroundColor: '#f8fafc',
              padding: '2px',
              borderRadius: '8px',
              border: '1px solid #e2e8f0',
            }}
          >
            <button
              type="button"
              onClick={() => onViewportChange('desktop')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                padding: '5px 9px',
                borderRadius: '6px',
                border: 'none',
                cursor: 'pointer',
                backgroundColor: viewport === 'desktop' ? '#ffffff' : 'transparent',
                color: viewport === 'desktop' ? '#0f172a' : '#94a3b8',
                boxShadow: viewport === 'desktop' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                fontSize: '11px',
                fontWeight: 600,
              }}
              title="Desktop View (100% width)"
            >
              <Monitor size={14} />
              <span>Desktop</span>
            </button>

            <button
              type="button"
              onClick={() => onViewportChange('tablet')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                padding: '5px 9px',
                borderRadius: '6px',
                border: 'none',
                cursor: 'pointer',
                backgroundColor: viewport === 'tablet' ? '#ffffff' : 'transparent',
                color: viewport === 'tablet' ? '#0f172a' : '#94a3b8',
                boxShadow: viewport === 'tablet' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                fontSize: '11px',
                fontWeight: 600,
              }}
              title="Tablet View (768px width)"
            >
              <Tablet size={14} />
              <span>768px</span>
            </button>

            <button
              type="button"
              onClick={() => onViewportChange('mobile')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                padding: '5px 9px',
                borderRadius: '6px',
                border: 'none',
                cursor: 'pointer',
                backgroundColor: viewport === 'mobile' ? '#ffffff' : 'transparent',
                color: viewport === 'mobile' ? '#0f172a' : '#94a3b8',
                boxShadow: viewport === 'mobile' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                fontSize: '11px',
                fontWeight: 600,
              }}
              title="Mobile View (375px width)"
            >
              <Smartphone size={14} />
              <span>375px</span>
            </button>
          </div>
        )}

        {/* Model & Latency Badges */}
        {modelUsed && (
          <span
            style={{
              padding: '3px 8px',
              borderRadius: '6px',
              fontSize: '11px',
              fontWeight: 600,
              backgroundColor: '#f1f5f9',
              color: '#475569',
              border: '1px solid #e2e8f0',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <Sparkles size={11} color="#6366f1" />
            <span>{modelUsed}</span>
          </span>
        )}

        {typeof executionTimeMs === 'number' && (
          <span
            style={{
              padding: '3px 8px',
              borderRadius: '6px',
              fontSize: '11px',
              fontWeight: 600,
              backgroundColor: '#ecfdf5',
              color: '#065f46',
              border: '1px solid #a7f3d0',
            }}
          >
            ⚡ {executionTimeMs}ms
          </span>
        )}
      </div>

      {/* RIGHT: Action Controls (Refresh, New Tab, Copy, Fullscreen) */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        {outputType === 'website' && tab === 'preview' && (
          <button
            type="button"
            onClick={onRefresh}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '5px 10px',
              borderRadius: '6px',
              border: '1px solid #cbd5e1',
              backgroundColor: '#ffffff',
              color: '#475569',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
            title="Reload sandbox preview"
          >
            <RotateCw size={13} />
            <span>Refresh</span>
          </button>
        )}

        {outputType === 'website' && onOpenInNewTab && (
          <button
            type="button"
            onClick={onOpenInNewTab}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '5px 10px',
              borderRadius: '6px',
              border: '1px solid #cbd5e1',
              backgroundColor: '#ffffff',
              color: '#475569',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
            title="Open website in new browser tab"
          >
            <ExternalLink size={13} />
            <span>New Tab</span>
          </button>
        )}

        <button
          type="button"
          onClick={onCopyCode}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            padding: '5px 10px',
            borderRadius: '6px',
            border: '1px solid #cbd5e1',
            backgroundColor: '#ffffff',
            color: isCopied ? '#059669' : '#475569',
            fontSize: '12px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
          title="Copy generated code or text"
        >
          {isCopied ? <Check size={13} /> : <Copy size={13} />}
          <span>{isCopied ? 'Copied!' : outputType === 'code' ? 'Copy Code' : 'Copy Output'}</span>
        </button>

        <button
          type="button"
          onClick={onToggleFullscreen}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            padding: '5px 10px',
            borderRadius: '6px',
            border: '1px solid #cbd5e1',
            backgroundColor: isFullscreen ? '#f5f3ff' : '#ffffff',
            color: isFullscreen ? '#4338ca' : '#475569',
            fontSize: '12px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
          title={isFullscreen ? 'Exit Fullscreen (Esc)' : 'Expand Fullscreen Preview'}
        >
          {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          <span>{isFullscreen ? 'Exit' : 'Fullscreen'}</span>
        </button>
      </div>
    </div>
  );
};
