/**
 * outputClassifier.ts
 * ============================================================================
 * Intelligent Output Detection & Code Extraction Engine for AIIMS Clarity.
 *
 * Classifies AI outputs into:
 *  - 'website': Full interactive web pages, landing pages, dashboards, e-commerce, portfolios.
 *  - 'code': Standalone programming functions, algorithms, snippets (JS, Python, TS, etc.).
 *  - 'markdown': Formatted explanations, comparison guides, reports, essays.
 * ============================================================================
 */

import { sanitizeImageSrc } from './urlSecurity';

export type OutputType = 'image' | 'svg' | 'website' | 'code' | 'markdown' | 'text';

export interface ExtractedWebsite {
  fullDocument: string;
  sourceCode: string;
  hasInteractiveScripts: boolean;
  hasCustomStyles: boolean;
  detectedTitle?: string;
}

export interface ExtractedCodeSnippet {
  code: string;
  language: string;
  explanation?: string;
}

/**
 * Safely unescapes or extracts content from API wrapper JSON or malformed responses.
 */
export const cleanAndExtractContent = (raw: string): string => {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed.output === 'string') return parsed.output;
      if (typeof parsed.response === 'string') return parsed.response;
      if (typeof parsed.content === 'string') return parsed.content;
      if (typeof parsed.text === 'string') return parsed.text;
      if (typeof parsed.summary === 'string') return parsed.summary;
    } catch {
      // not valid JSON, leave as is
    }
  }
  return raw;
};

/**
 * Normalizes and analyzes AI text output to determine appropriate rendering mode.
 * Honors explicit expectedOutputType task metadata first before applying heuristics.
 */
export const detectOutputType = (rawOutput: string, expectedOutputType?: string): OutputType => {
  const cleaned = cleanAndExtractContent(rawOutput);
  const text = cleaned.trim();

  // 0. Explicit task metadata check (direct classification, do not guess)
  if (expectedOutputType) {
    const normExpected = expectedOutputType.toLowerCase().trim();
    if (normExpected === 'image') {
      if (text && /^(?:javascript|vbscript|file):/i.test(text)) {
        return 'text';
      }
      if (text && /^data:/i.test(text) && !sanitizeImageSrc(text)) {
        return 'text';
      }
      return 'image';
    }
    if (normExpected === 'svg') return 'svg';
    if (normExpected === 'website' || normExpected === 'html') return 'website';
    if (normExpected === 'code') return 'code';
    if (
      normExpected === 'markdown' ||
      normExpected === 'schema' ||
      normExpected === 'workflow' ||
      normExpected === 'prompt' ||
      normExpected === 'summary' ||
      normExpected === 'report' ||
      normExpected === 'analysis' ||
      normExpected === 'sop' ||
      normExpected === 'text'
    ) {
      // If direct image URL, still treat as image; otherwise it's markdown
      const isDirectImg =
        /^https?:\/\/[^\s]+?\.(?:png|jpe?g|webp|gif|svg|avif)(?:\?[^\s]*)?$/i.test(text) ||
        /^https?:\/\/images\.unsplash\.com\/[^\s]+$/i.test(text);
      if (isDirectImg) return 'image';
      return 'markdown';
    }
  }

  if (!text) {
    return 'markdown';
  }

  // 1. Direct Image URL or Raster Data URI Check (never SVG data URIs)
  const isDirectImageUrl =
    /^https?:\/\/[^\s]+?\.(?:png|jpe?g|webp|gif|avif)(?:\?[^\s]*)?$/i.test(text) ||
    /^https?:\/\/images\.unsplash\.com\/[^\s]+$/i.test(text) ||
    /^data:image\/(?:png|jpeg|jpg|webp|gif|avif);base64,[A-Za-z0-9+/=]+$/i.test(text);

  if (isDirectImageUrl) {
    return 'image';
  }

  // 2. SVG Vector Check (pure SVG markup or ```svg code fence)
  const isSvgMarkup =
    /^<svg[\s\S]*?<\/svg>$/i.test(text) ||
    /^```(?:xml|svg)\s*<svg[\s\S]*?<\/svg>\s*```$/i.test(text);

  if (isSvgMarkup) {
    return 'svg';
  }

  // 3. Explicit HTML document
  const hasDocType = /<!DOCTYPE\s+html/i.test(text);
  const hasHtmlTag = /<html[\s>]/i.test(text);
  const hasBodyTag = /<body[\s>]/i.test(text);

  if (hasDocType || hasHtmlTag || hasBodyTag) {
    return 'website';
  }

  // 4. Code Blocks
  const codeBlockMatch = text.match(/^```([a-zA-Z0-9_-]+)?\s*([\s\S]*?)```$/);
  if (codeBlockMatch) {
    const lang = (codeBlockMatch[1] || '').toLowerCase();
    if (['html', 'htm'].includes(lang)) {
      const innerHtml = codeBlockMatch[2];
      const hasWebTags =
        /<(?:header|nav|main|section|article|footer|aside|form|table|button|div|style|script|p|h[1-6])[\s>]/i.test(
          innerHtml
        );
      if (hasWebTags) {
        return 'website';
      }
    }
    if (
      [
        'javascript',
        'js',
        'typescript',
        'ts',
        'tsx',
        'jsx',
        'python',
        'py',
        'sql',
        'json',
        'css',
        'bash',
        'sh',
        'rust',
        'go',
        'java',
        'c',
        'cpp',
      ].includes(lang)
    ) {
      return 'code';
    }
  }

  // Check if text is predominantly a programming function or algorithm
  const isFunctionDefinition =
    /^(?:export\s+)?(?:async\s+)?(?:function\s+[a-zA-Z0-9_$]+|\b(?:const|let|var)\s+[a-zA-Z0-9_$]+\s*=\s*(?:async\s*)?\([^)]*\)\s*=>|class\s+[a-zA-Z0-9_$]+|def\s+[a-zA-Z0-9_$]+)/.test(
      text
    );
  if (isFunctionDefinition && !text.includes('# ') && !text.includes('## ')) {
    return 'code';
  }

  // Check if text contains multiple code blocks without major markdown prose
  const textWithoutCode = text.replace(/```[\s\S]*?```/g, '').trim();
  const allCodeBlocks = text.match(/```[\s\S]*?```/g) || [];

  if (allCodeBlocks.length === 1 && textWithoutCode.length < 120) {
    // Mostly just one code snippet
    const singleBlock = allCodeBlocks[0];
    if (/```(?:html|htm|xml)/i.test(singleBlock)) {
      return 'website';
    }
    return 'code';
  }

  // 3. Otherwise, classify as structured Markdown (explanations, essays, comparisons)
  return 'markdown';
};

/**
 * Extracts and synthesizes a complete, standalone, responsive HTML5 document
 * suitable for sandboxed iframe live rendering.
 */
export const extractWebCode = (rawOutput: string): ExtractedWebsite => {
  const text = (rawOutput || '').trim();

  let extractedHtml = '';
  let extractedCss = '';
  let extractedJs = '';
  let title = 'Interactive Preview';

  // Case A: Full HTML document already present
  if (/<!DOCTYPE\s+html/i.test(text) || (/<html[\s>]/i.test(text) && /<\/html>/i.test(text))) {
    // If inside a markdown block, extract it
    const blockMatch = text.match(
      /```(?:html|htm|xml)?\s*(<!DOCTYPE[\s\S]*?<\/html>|<html[\s\S]*?<\/html>)\s*```/i
    );
    if (blockMatch) {
      extractedHtml = blockMatch[1].trim();
    } else {
      // Find where <!DOCTYPE or <html starts and </html> ends
      const startIdx = text.search(/<!DOCTYPE|<html/i);
      const endMatch = text.match(/<\/html>/i);
      if (startIdx !== -1 && endMatch && endMatch.index !== undefined) {
        extractedHtml = text.substring(startIdx, endMatch.index + 7).trim();
      } else {
        extractedHtml = text;
      }
    }
  } else {
    // Case B: Markdown code blocks with HTML, CSS, and/or JS
    const htmlBlocks: string[] = [];
    const cssBlocks: string[] = [];
    const jsBlocks: string[] = [];

    const codeFenceRegex = /```([a-zA-Z0-9_-]+)?\s*([\s\S]*?)```/g;
    let match;
    while ((match = codeFenceRegex.exec(text)) !== null) {
      const lang = (match[1] || '').toLowerCase();
      const code = match[2].trim();

      if (['html', 'htm', 'xml'].includes(lang)) {
        htmlBlocks.push(code);
      } else if (['css', 'style', 'styles'].includes(lang)) {
        cssBlocks.push(code);
      } else if (['js', 'javascript', 'ts', 'typescript'].includes(lang)) {
        jsBlocks.push(code);
      }
    }

    if (htmlBlocks.length > 0) {
      extractedHtml = htmlBlocks.join('\n\n');
      extractedCss = cssBlocks.join('\n\n');
      extractedJs = jsBlocks.join('\n\n');
    } else {
      // Look for raw HTML snippet
      const rawHtmlMatch = text.match(/<(?!(?:[a-zA-Z0-9_]+>))([a-zA-Z0-9_-]+)[\s\S]*?<\/\1>/);
      if (rawHtmlMatch) {
        extractedHtml = text;
      } else {
        extractedHtml = text;
      }
    }
  }

  // Detect title from <title> tag or <h1>
  const titleMatch =
    extractedHtml.match(/<title[^>]*>([^<]+)<\/title>/i) ||
    extractedHtml.match(/<h1[^>]*>([^<]+)<\/h1>/i);
  if (titleMatch && titleMatch[1]) {
    title = titleMatch[1].trim();
  }

  // If already a full document with DOCTYPE, ensure viewport and base styles are present
  let fullDocument = extractedHtml;
  const isFullDoc = /<!DOCTYPE\s+html/i.test(extractedHtml) || /<html[\s>]/i.test(extractedHtml);

  if (!isFullDoc) {
    fullDocument = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&display=swap" rel="stylesheet">
  <style>
    /* Modern responsive reset */
    *, *::before, *::after {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    body {
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      line-height: 1.6;
      color: #0f172a;
      background-color: #ffffff;
      -webkit-font-smoothing: antialiased;
    }
    img {
      max-width: 100%;
      height: auto;
      display: block;
    }
    button, input, select, textarea {
      font-family: inherit;
    }
    ${extractedCss}
  </style>
</head>
<body>
  ${extractedHtml}
  ${
    extractedJs
      ? `<script>
    try {
      ${extractedJs}
    } catch (e) {
      console.warn('Execution error:', e);
    }
  <\/script>`
      : ''
  }
</body>
</html>`;
  } else {
    // If full document, inject any separately extracted CSS or JS if not already inside
    if (extractedCss && !extractedHtml.includes(extractedCss)) {
      fullDocument = fullDocument.replace('</head>', `<style>${extractedCss}</style></head>`);
    }
    if (extractedJs && !extractedHtml.includes(extractedJs)) {
      fullDocument = fullDocument.replace('</body>', `<script>${extractedJs}<\/script></body>`);
    }
    // Ensure viewport meta tag exists for responsive previews
    if (!/<meta[^>]+viewport/i.test(fullDocument)) {
      fullDocument = fullDocument.replace(
        '<head>',
        '<head><meta name="viewport" content="width=device-width, initial-scale=1.0">'
      );
    }
  }

  const hasInteractiveScripts = /<script/i.test(fullDocument) || extractedJs.length > 0;
  const hasCustomStyles = /<style/i.test(fullDocument) || extractedCss.length > 0;

  return {
    fullDocument,
    sourceCode: extractedHtml || text,
    hasInteractiveScripts,
    hasCustomStyles,
    detectedTitle: title,
  };
};

/**
 * Extracts code snippet and detected language from output.
 */
export const extractCodeSnippet = (rawOutput: string): ExtractedCodeSnippet => {
  const text = (rawOutput || '').trim();

  // Match code fences ```lang ... ```
  const match = text.match(/```([a-zA-Z0-9_-]+)?\s*([\s\S]*?)```/);
  if (match) {
    const language = match[1] || 'javascript';
    const code = match[2].trim();
    const explanation = text.replace(match[0], '').trim();
    return {
      code,
      language,
      explanation: explanation.length > 0 ? explanation : undefined,
    };
  }

  return {
    code: text,
    language: 'javascript',
  };
};

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
