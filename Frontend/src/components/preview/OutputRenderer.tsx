import React, { useState, useEffect, useMemo } from 'react';
import {
  detectOutputType,
  cleanAndExtractContent,
  extractWebCode,
  extractCodeSnippet,
  OutputType,
} from '../../utils/outputClassifier';
import { PreviewToolbar, ViewportMode, ViewTab } from './PreviewToolbar';
import { LivePreview } from './LivePreview';
import { CodeViewer } from './CodeViewer';
import { MarkdownViewer } from './MarkdownViewer';
import { ImagePreview } from './ImagePreview';
import { SvgPreview } from './SvgPreview';
import { Sparkles, Terminal, AlertCircle, Loader2 } from 'lucide-react';

export interface OutputRendererProps {
  output?: string;
  model?: string;
  executionTimeMs?: number;
  timestamp?: string;
  isRunning?: boolean;
  onRestorePrompt?: () => void;
  canRestorePrompt?: boolean;
  expectedOutputType?: string;
  imageUrl?: string;
  outputType?: OutputType;
}

export const OutputRenderer: React.FC<OutputRendererProps> = ({
  output = '',
  model,
  executionTimeMs,
  timestamp,
  isRunning = false,
  onRestorePrompt,
  canRestorePrompt = false,
  expectedOutputType,
  imageUrl,
  outputType: propOutputType,
}) => {
  const cleanedOutput = useMemo(() => cleanAndExtractContent(output), [output]);

  // Detect classification honoring explicit expectedOutputType first
  const outputType: OutputType = useMemo(() => {
    if (propOutputType) return propOutputType;
    return detectOutputType(cleanedOutput, expectedOutputType);
  }, [cleanedOutput, expectedOutputType, propOutputType]);

  // Extract website bundle if output is a website
  const websiteBundle = useMemo(() => {
    if (outputType === 'website') {
      return extractWebCode(cleanedOutput);
    }
    return null;
  }, [cleanedOutput, outputType]);

  // Extract code snippet if output is code
  const codeSnippet = useMemo(() => {
    if (outputType === 'code') {
      return extractCodeSnippet(cleanedOutput);
    }
    return null;
  }, [cleanedOutput, outputType]);

  // View state
  const [activeTab, setActiveTab] = useState<ViewTab>('preview');
  const [viewport, setViewport] = useState<ViewportMode>('desktop');
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [refreshKey, setRefreshKey] = useState<number>(0);
  const [isCopied, setIsCopied] = useState<boolean>(false);

  // Sync default tab if type changes
  useEffect(() => {
    if (outputType === 'code') {
      setActiveTab('code');
    } else {
      setActiveTab('preview');
    }
  }, [outputType]);

  // Fullscreen keyboard listener (Escape key to exit)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFullscreen]);

  // Refresh handler
  const handleRefresh = () => {
    setRefreshKey((prev) => prev + 1);
  };

  // Copy handler
  const handleCopyCode = () => {
    let textToCopy = cleanedOutput;
    if (outputType === 'image') {
      textToCopy = imageUrl || cleanedOutput;
    } else if (outputType === 'website' && websiteBundle) {
      textToCopy = websiteBundle.fullDocument;
    } else if (outputType === 'code' && codeSnippet) {
      textToCopy = codeSnippet.code;
    }

    if (!textToCopy) return;

    navigator.clipboard.writeText(textToCopy).then(() => {
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2000);
    });
  };

  // Open in new tab handler
  const handleOpenInNewTab = () => {
    if (outputType === 'image') {
      const targetUrl = imageUrl || output;
      if (targetUrl) window.open(targetUrl, '_blank', 'noopener,noreferrer');
      return;
    }

    if (!websiteBundle) return;
    try {
      const blob = new Blob([websiteBundle.fullDocument], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const newWin = window.open(url, '_blank', 'noopener,noreferrer');
      if (newWin) {
        // Automatically revoke object URL after window is given time to initialize
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
    } catch (err) {
      console.warn('Failed to open preview in new tab:', err);
    }
  };

  // 1. Loading State
  if (isRunning) {
    return (
      <div
        style={{
          borderRadius: '12px',
          border: '1.5px dashed #c7d2fe',
          backgroundColor: '#faf9ff',
          padding: '48px 24px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '14px',
          minHeight: '280px',
        }}
      >
        <div
          style={{
            width: '48px',
            height: '48px',
            borderRadius: '50%',
            backgroundColor: '#ede9fe',
            color: '#6366f1',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Loader2 size={24} className="aiims-spin" />
        </div>
        <div style={{ textAlign: 'center' }}>
          <h4 style={{ fontSize: '15px', fontWeight: 700, margin: '0 0 4px', color: '#1e1b4b' }}>
            AI Engine Generating Live Creation...
          </h4>
          <p style={{ fontSize: '13px', color: '#64748b', margin: 0 }}>
            Parsing layout semantics, reactive components, and styling rules.
          </p>
        </div>
      </div>
    );
  }

  // 2. Empty State
  if (!output || !output.trim()) {
    return (
      <div
        style={{
          borderRadius: '12px',
          border: '1px dashed #cbd5e1',
          backgroundColor: '#f8fafc',
          padding: '40px 20px',
          textAlign: 'center',
          color: '#64748b',
          minHeight: '180px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '10px',
        }}
      >
        <Terminal size={24} color="#94a3b8" />
        <span style={{ fontSize: '13.5px', fontWeight: 600 }}>
          No AI output generated yet. Enter a prompt above and click "Run Prompt".
        </span>
      </div>
    );
  }

  // Content render switcher
  const renderMainContent = (viewHeight: string | number) => {
    if (outputType === 'image') {
      return (
        <ImagePreview imageUrl={imageUrl || cleanedOutput} height={viewHeight} modelUsed={model} />
      );
    }

    if (outputType === 'svg') {
      return <SvgPreview svgContent={cleanedOutput} height={viewHeight} modelUsed={model} />;
    }

    if (outputType === 'website' && websiteBundle) {
      if (activeTab === 'preview') {
        return (
          <LivePreview
            htmlContent={websiteBundle.fullDocument}
            viewport={viewport}
            refreshKey={refreshKey}
            height={viewHeight}
            onRefresh={handleRefresh}
          />
        );
      }
      return (
        <CodeViewer
          code={websiteBundle.sourceCode || websiteBundle.fullDocument}
          language="html"
          height={viewHeight}
        />
      );
    }

    if (outputType === 'code' && codeSnippet) {
      return (
        <CodeViewer code={codeSnippet.code} language={codeSnippet.language} height={viewHeight} />
      );
    }

    if (outputType === 'text') {
      return (
        <div
          style={{
            padding: '24px 28px',
            fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
            fontSize: '14.5px',
            lineHeight: 1.7,
            color: '#1e293b',
            whiteSpace: 'pre-wrap',
            backgroundColor: '#ffffff',
            minHeight: viewHeight,
            overflow: 'auto',
          }}
        >
          {cleanedOutput}
        </div>
      );
    }

    return <MarkdownViewer content={cleanedOutput} height={viewHeight} />;
  };

  // Fullscreen Container Modal
  if (isFullscreen) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Fullscreen Website Preview"
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: '#0f172a',
          zIndex: 99999,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <PreviewToolbar
          tab={activeTab}
          onTabChange={setActiveTab}
          viewport={viewport}
          onViewportChange={setViewport}
          isFullscreen={true}
          onToggleFullscreen={() => setIsFullscreen(false)}
          onRefresh={handleRefresh}
          onOpenInNewTab={
            outputType === 'website' || outputType === 'image' ? handleOpenInNewTab : undefined
          }
          onCopyCode={handleCopyCode}
          isCopied={isCopied}
          modelUsed={model}
          executionTimeMs={executionTimeMs}
          outputType={outputType}
        />
        <div style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
          {renderMainContent('calc(100vh - 54px)')}
        </div>
      </div>
    );
  }

  // Normal Inline Container
  return (
    <div
      style={{
        borderRadius: '12px',
        border: '1px solid #e2e8f0',
        backgroundColor: '#ffffff',
        boxShadow: '0 4px 12px rgba(99, 102, 241, 0.05)',
        overflow: 'hidden',
        transition: 'all 0.2s ease',
      }}
    >
      {/* Top Interactive Toolbar */}
      <PreviewToolbar
        tab={activeTab}
        onTabChange={setActiveTab}
        viewport={viewport}
        onViewportChange={setViewport}
        isFullscreen={false}
        onToggleFullscreen={() => setIsFullscreen(true)}
        onRefresh={handleRefresh}
        onOpenInNewTab={
          outputType === 'website' || outputType === 'image' ? handleOpenInNewTab : undefined
        }
        onCopyCode={handleCopyCode}
        isCopied={isCopied}
        modelUsed={model}
        executionTimeMs={executionTimeMs}
        outputType={outputType}
      />

      {/* Main Preview/Code/Markdown Area */}
      {renderMainContent('540px')}
    </div>
  );
};
