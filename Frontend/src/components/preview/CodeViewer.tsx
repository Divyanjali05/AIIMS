import React, { useState } from 'react';
import { Copy, Check, FileCode2 } from 'lucide-react';

export interface CodeViewerProps {
  code: string;
  language?: string;
  height?: string | number;
}

export const CodeViewer: React.FC<CodeViewerProps> = ({
  code,
  language = 'html',
  height = '520px',
}) => {
  const [copied, setCopied] = useState<boolean>(false);

  const handleCopy = () => {
    if (!code) return;
    navigator.clipboard.writeText(code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  const lines = (code || '').split('\n');

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        minHeight: typeof height === 'number' ? `${height}px` : height,
        height: typeof height === 'number' ? `${height}px` : height,
        backgroundColor: '#0f172a',
        color: '#f8fafc',
        fontFamily:
          "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', monospace",
        fontSize: '13px',
        lineHeight: 1.6,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* Code Header Bar */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '8px 16px',
          backgroundColor: '#1e293b',
          borderBottom: '1px solid #334155',
          userSelect: 'none',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <FileCode2 size={14} color="#818cf8" />
          <span
            style={{
              fontSize: '11.5px',
              fontWeight: 700,
              color: '#94a3b8',
              textTransform: 'uppercase',
            }}
          >
            {language} Source Code
          </span>
          <span style={{ fontSize: '11px', color: '#64748b' }}>({lines.length} lines)</span>
        </div>

        <button
          type="button"
          onClick={handleCopy}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            padding: '4px 10px',
            borderRadius: '6px',
            backgroundColor: copied ? '#065f46' : '#334155',
            color: copied ? '#34d399' : '#e2e8f0',
            border: 'none',
            fontSize: '11.5px',
            fontWeight: 600,
            cursor: 'pointer',
            transition: 'background-color 0.15s ease',
          }}
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>

      {/* Code Area with Line Numbers */}
      <div
        style={{
          flex: 1,
          overflow: 'auto',
          display: 'flex',
          padding: '12px 0',
        }}
      >
        {/* Line Numbers Column */}
        <div
          style={{
            width: '48px',
            paddingRight: '12px',
            textAlign: 'right',
            color: '#475569',
            userSelect: 'none',
            fontSize: '12px',
            lineHeight: 1.6,
            borderRight: '1px solid #1e293b',
          }}
        >
          {lines.map((_, i) => (
            <div key={i}>{i + 1}</div>
          ))}
        </div>

        {/* Code Content Column */}
        <pre
          style={{
            flex: 1,
            margin: 0,
            paddingLeft: '16px',
            paddingRight: '20px',
            color: '#e2e8f0',
            overflowX: 'auto',
            whiteSpace: 'pre',
            fontFamily: 'inherit',
            fontSize: 'inherit',
            lineHeight: 'inherit',
          }}
        >
          <code>{code}</code>
        </pre>
      </div>
    </div>
  );
};
