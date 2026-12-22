import React from 'react';

const INLINE_PATTERN =
  /(\*\*[^*\n]+\*\*|__[^_\n]+__|`[^`\n]+`|(?<![\w*])\*[^\s*](?:[^*\n]*[^\s*])?\*(?![\w*]))/g;

export const renderInline = (line: string): React.ReactNode =>
  line.split(INLINE_PATTERN).map((part, i) => {
    if (/^(\*\*|__).+\1$/.test(part)) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (/^\*[^*]+\*$/.test(part)) return <em key={i}>{part.slice(1, -1)}</em>;
    if (/^`.+`$/.test(part)) return <code key={i}>{part.slice(1, -1)}</code>;
    return part;
  });

/** One-line preview of Markdown text, without its markers. */
export const toPlainText = (text?: string | null): string =>
  (text || '')
    .replace(/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/gm, '')
    .replace(/^\s*(#{1,6}|[-*])\s+/gm, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/(?<![\w*])\*([^\s*][^*\n]*)\*(?![\w*])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Shows text a learner wrote with simple Markdown (headings, bold, bullets, code) without the
 * raw markers. Colours come from the parent, and the text is never parsed as HTML.
 */
export const FormattedText: React.FC<{ text?: string | null }> = ({ text }) => {
  let inCode = false;
  return (
    <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
      {(text || '').split('\n').map((line, i) => {
        if (line.trim().startsWith('```')) {
          inCode = !inCode;
          return null;
        }
        if (inCode) {
          return (
            <div key={i} style={{ fontFamily: 'ui-monospace, Menlo, Consolas, monospace' }}>
              {line || '\u00A0'}
            </div>
          );
        }
        if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
          return (
            <hr
              key={i}
              style={{ border: 'none', borderTop: '1px solid currentColor', opacity: 0.25 }}
            />
          );
        }
        const heading = line.match(/^\s*#{1,6}\s+(.*)$/);
        if (heading) {
          return (
            <div key={i} style={{ fontWeight: 800 }}>
              {renderInline(heading[1].replace(/\*\*/g, ''))}
            </div>
          );
        }
        const bullet = line.match(/^(\s*)[-*]\s+(.*)$/);
        return (
          <div key={i}>
            {bullet ? (
              <>
                {bullet[1]}• {renderInline(bullet[2])}
              </>
            ) : (
              renderInline(line || '\u00A0')
            )}
          </div>
        );
      })}
    </div>
  );
};
