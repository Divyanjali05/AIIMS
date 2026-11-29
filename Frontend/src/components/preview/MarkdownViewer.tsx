import React from 'react';
import { FileText, Copy, Check } from 'lucide-react';

export interface MarkdownViewerProps {
  content: string;
  height?: string | number;
}

export const MarkdownViewer: React.FC<MarkdownViewerProps> = ({ content, height = '520px' }) => {
  const [copied, setCopied] = React.useState<boolean>(false);

  const handleCopy = () => {
    if (!content) return;
    navigator.clipboard.writeText(content).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  // Structured lightweight Markdown parser into React nodes
  const renderFormattedMarkdown = (raw: string) => {
    const lines = (raw || '').split('\n');
    const elements: React.ReactNode[] = [];
    let inTable = false;
    let tableRows: string[][] = [];
    let tableHeader: string[] = [];
    let inCodeBlock = false;
    let codeLanguage = '';
    let codeLines: string[] = [];

    const flushTable = (key: string) => {
      if (tableHeader.length > 0 || tableRows.length > 0) {
        elements.push(
          <div
            key={key}
            style={{
              overflowX: 'auto',
              margin: '16px 0',
              borderRadius: '8px',
              border: '1px solid #e2e8f0',
            }}
          >
            <table
              style={{
                width: '100%',
                borderCollapse: 'collapse',
                fontSize: '13.5px',
                textAlign: 'left',
              }}
            >
              {tableHeader.length > 0 && (
                <thead>
                  <tr style={{ backgroundColor: '#f8fafc', borderBottom: '2px solid #cbd5e1' }}>
                    {tableHeader.map((h, i) => (
                      <th
                        key={i}
                        style={{
                          padding: '10px 14px',
                          fontWeight: 700,
                          color: '#0f172a',
                        }}
                      >
                        {formatInline(h)}
                      </th>
                    ))}
                  </tr>
                </thead>
              )}
              <tbody>
                {tableRows.map((row, rIdx) => (
                  <tr
                    key={rIdx}
                    style={{
                      borderBottom: '1px solid #f1f5f9',
                      backgroundColor: rIdx % 2 === 0 ? '#ffffff' : '#fafafa',
                    }}
                  >
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} style={{ padding: '9px 14px', color: '#334155' }}>
                        {formatInline(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
        tableHeader = [];
        tableRows = [];
        inTable = false;
      }
    };

    const flushCodeBlock = (key: string) => {
      if (codeLines.length > 0) {
        elements.push(
          <div
            key={key}
            style={{
              margin: '14px 0',
              borderRadius: '8px',
              overflow: 'hidden',
              backgroundColor: '#0f172a',
              border: '1px solid #1e293b',
            }}
          >
            {codeLanguage && (
              <div
                style={{
                  padding: '4px 12px',
                  backgroundColor: '#1e293b',
                  fontSize: '11px',
                  fontWeight: 700,
                  color: '#94a3b8',
                  textTransform: 'uppercase',
                }}
              >
                {codeLanguage}
              </div>
            )}
            <pre
              style={{
                margin: 0,
                padding: '12px 16px',
                color: '#e2e8f0',
                fontSize: '13px',
                lineHeight: 1.55,
                overflowX: 'auto',
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
              }}
            >
              <code>{codeLines.join('\n')}</code>
            </pre>
          </div>
        );
        codeLines = [];
        codeLanguage = '';
        inCodeBlock = false;
      }
    };

    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx];
      const trimmed = line.trim();

      // Code blocks
      if (trimmed.startsWith('```')) {
        if (inCodeBlock) {
          flushCodeBlock(`code-${idx}`);
        } else {
          flushTable(`table-${idx}`);
          inCodeBlock = true;
          codeLanguage = trimmed.replace('```', '').trim();
        }
        continue;
      }

      if (inCodeBlock) {
        codeLines.push(line);
        continue;
      }

      // Tables
      if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
        const cells = trimmed
          .slice(1, -1)
          .split('|')
          .map((c) => c.trim());
        // Check if separator line e.g. |---|---|
        if (cells.every((c) => /^:?-+:?$/.test(c))) {
          inTable = true;
          continue;
        }

        if (!inTable) {
          tableHeader = cells;
          inTable = true;
        } else {
          tableRows.push(cells);
        }
        continue;
      } else if (inTable) {
        flushTable(`table-${idx}`);
      }

      // Headings
      if (trimmed.startsWith('# ')) {
        elements.push(
          <h1
            key={`h1-${idx}`}
            style={{
              fontSize: '22px',
              fontWeight: 800,
              color: '#0f172a',
              margin: '22px 0 10px',
              letterSpacing: '-0.02em',
            }}
          >
            {formatInline(trimmed.substring(2))}
          </h1>
        );
        continue;
      }
      if (trimmed.startsWith('## ')) {
        elements.push(
          <h2
            key={`h2-${idx}`}
            style={{
              fontSize: '18px',
              fontWeight: 700,
              color: '#1e293b',
              margin: '18px 0 8px',
              letterSpacing: '-0.01em',
              borderBottom: '1px solid #f1f5f9',
              paddingBottom: '4px',
            }}
          >
            {formatInline(trimmed.substring(3))}
          </h2>
        );
        continue;
      }
      if (trimmed.startsWith('### ')) {
        elements.push(
          <h3
            key={`h3-${idx}`}
            style={{
              fontSize: '15px',
              fontWeight: 700,
              color: '#334155',
              margin: '14px 0 6px',
            }}
          >
            {formatInline(trimmed.substring(4))}
          </h3>
        );
        continue;
      }

      // Bullet points
      if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
        elements.push(
          <li
            key={`li-${idx}`}
            style={{
              margin: '4px 0 4px 20px',
              color: '#334155',
              lineHeight: 1.6,
              fontSize: '14px',
            }}
          >
            {formatInline(trimmed.substring(2))}
          </li>
        );
        continue;
      }

      // Numbered points
      const numMatch = trimmed.match(/^(\d+)\.\s+(.*)$/);
      if (numMatch) {
        elements.push(
          <div
            key={`num-${idx}`}
            style={{
              display: 'flex',
              gap: '8px',
              margin: '5px 0',
              fontSize: '14px',
              lineHeight: 1.6,
              color: '#334155',
            }}
          >
            <span style={{ fontWeight: 700, color: '#6366f1' }}>{numMatch[1]}.</span>
            <span>{formatInline(numMatch[2])}</span>
          </div>
        );
        continue;
      }

      // Blockquotes
      if (trimmed.startsWith('> ')) {
        elements.push(
          <blockquote
            key={`quote-${idx}`}
            style={{
              margin: '10px 0',
              padding: '8px 14px',
              borderLeft: '3px solid #818cf8',
              backgroundColor: '#f8fafc',
              color: '#475569',
              fontSize: '13.5px',
              fontStyle: 'italic',
              borderRadius: '0 6px 6px 0',
            }}
          >
            {formatInline(trimmed.substring(2))}
          </blockquote>
        );
        continue;
      }

      // Empty line
      if (trimmed === '') {
        continue;
      }

      // Normal paragraph
      elements.push(
        <p
          key={`p-${idx}`}
          style={{
            margin: '8px 0',
            fontSize: '14px',
            lineHeight: 1.7,
            color: '#334155',
          }}
        >
          {formatInline(line)}
        </p>
      );
    }

    if (inCodeBlock) flushCodeBlock('code-end');
    if (inTable) flushTable('table-end');

    return elements;
  };

  // Helper for bold, italic, and inline code formatting
  const formatInline = (text: string): React.ReactNode => {
    const parts: React.ReactNode[] = [];
    let remainder = text;
    let k = 0;

    // Pattern matches `inline code`, **bold**, *italic*
    const inlineRegex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/;

    while (remainder.length > 0) {
      const match = remainder.match(inlineRegex);
      if (!match || match.index === undefined) {
        parts.push(remainder);
        break;
      }

      if (match.index > 0) {
        parts.push(remainder.substring(0, match.index));
      }

      const matchedStr = match[0];
      if (matchedStr.startsWith('`') && matchedStr.endsWith('`')) {
        parts.push(
          <code
            key={`inline-code-${k++}`}
            style={{
              padding: '2px 5px',
              borderRadius: '4px',
              backgroundColor: '#f1f5f9',
              color: '#0f172a',
              fontSize: '12.5px',
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
              border: '1px solid #e2e8f0',
            }}
          >
            {matchedStr.slice(1, -1)}
          </code>
        );
      } else if (matchedStr.startsWith('**') && matchedStr.endsWith('**')) {
        parts.push(
          <strong key={`bold-${k++}`} style={{ fontWeight: 700, color: '#0f172a' }}>
            {matchedStr.slice(2, -2)}
          </strong>
        );
      } else if (matchedStr.startsWith('*') && matchedStr.endsWith('*')) {
        parts.push(<em key={`italic-${k++}`}>{matchedStr.slice(1, -1)}</em>);
      }

      remainder = remainder.substring(match.index + matchedStr.length);
    }

    return <>{parts}</>;
  };

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        minHeight: typeof height === 'number' ? `${height}px` : height,
        height: typeof height === 'number' ? `${height}px` : height,
        backgroundColor: '#ffffff',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* Header bar */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '8px 16px',
          backgroundColor: '#f8fafc',
          borderBottom: '1px solid #e2e8f0',
          userSelect: 'none',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <FileText size={14} color="#6366f1" />
          <span
            style={{
              fontSize: '11.5px',
              fontWeight: 700,
              color: '#475569',
              textTransform: 'uppercase',
            }}
          >
            Explanatory Document View
          </span>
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
            backgroundColor: '#ffffff',
            color: copied ? '#059669' : '#475569',
            border: '1px solid #cbd5e1',
            fontSize: '11.5px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>

      {/* Document Content Area */}
      <div
        style={{
          flex: 1,
          padding: '20px 24px',
          overflowY: 'auto',
          backgroundColor: '#ffffff',
        }}
      >
        {renderFormattedMarkdown(content)}
      </div>
    </div>
  );
};
