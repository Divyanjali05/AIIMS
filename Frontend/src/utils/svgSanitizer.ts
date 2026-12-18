/**
 * svgSanitizer.ts
 * ============================================================================
 * Strict zero-dependency SVG sanitizer and sandboxed srcDoc builder.
 *
 * Defense-in-depth protections:
 * 1. Strips XML processing instructions, DOCTYPE/ENTITY, comments, and CDATA.
 * 2. Removes active/dangerous elements and their subtrees (`script`,
 *    `foreignObject`, `iframe`, `object`, `embed`, `style`, `animate*`, etc.).
 * 3. Allows only safe geometric, gradient, text, and clipping SVG elements.
 * 4. Blocks all `on*` event handlers, `javascript:` / `data:` / external URLs
 *    in `href`, `xlink:href`, CSS `style`, and `url(...)` references.
 * ============================================================================
 */

const ALLOWED_SVG_TAGS = new Set([
  'svg',
  'g',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'text',
  'tspan',
  'textpath',
  'defs',
  'lineargradient',
  'radialgradient',
  'stop',
  'clippath',
  'mask',
  'pattern',
  'marker',
  'symbol',
  'use',
  'title',
  'desc',
  'switch',
]);

const STRIP_SUBTREE_TAGS = new Set([
  'script',
  'foreignobject',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'base',
  'meta',
  'link',
  'style',
  'html',
  'head',
  'body',
  'audio',
  'video',
  'canvas',
  'animate',
  'animatemotion',
  'animatetransform',
  'set',
  'handler',
]);

const ALLOWED_SVG_ATTRS = new Set([
  'id',
  'class',
  'role',
  'aria-label',
  'aria-hidden',
  'viewbox',
  'width',
  'height',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'dx',
  'dy',
  'd',
  'points',
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-opacity',
  'stroke-miterlimit',
  'opacity',
  'transform',
  'gradientunits',
  'gradienttransform',
  'spreadmethod',
  'fx',
  'fy',
  'offset',
  'stop-color',
  'stop-opacity',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'letter-spacing',
  'text-anchor',
  'dominant-baseline',
  'alignment-baseline',
  'clip-path',
  'clip-rule',
  'mask',
  'marker-start',
  'marker-mid',
  'marker-end',
  'markerwidth',
  'markerheight',
  'refx',
  'refy',
  'orient',
  'patternunits',
  'preserveaspectratio',
  'xmlns',
  'xmlns:xlink',
  'version',
  'style',
  'href',
  'xlink:href',
]);

const CANONICAL_TAG_CASING: Record<string, string> = {
  lineargradient: 'linearGradient',
  radialgradient: 'radialGradient',
  clippath: 'clipPath',
  textpath: 'textPath',
};

const CANONICAL_ATTR_CASING: Record<string, string> = {
  viewbox: 'viewBox',
  gradientunits: 'gradientUnits',
  gradienttransform: 'gradientTransform',
  spreadmethod: 'spreadMethod',
  markerwidth: 'markerWidth',
  markerheight: 'markerHeight',
  refx: 'refX',
  refy: 'refY',
  patternunits: 'patternUnits',
  preserveaspectratio: 'preserveAspectRatio',
};

const LOCAL_FRAGMENT_REF_REGEX = /^#[A-Za-z_][A-Za-z0-9_.:-]*$/;
const SAFE_LOCAL_URL_FUNC_REGEX = /^url\(\s*#[A-Za-z_][A-Za-z0-9_.:-]*\s*\)$/i;

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function unwrapSvgCodeFence(raw: string): string {
  let cleaned = (raw || '').trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned
      .replace(/^```[a-zA-Z]*\n?/, '')
      .replace(/\n?```$/, '')
      .trim();
  }
  return cleaned;
}

function sanitizeInlineStyle(rawStyle: string): string | null {
  const declarations = rawStyle
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean);

  const safeDecls: string[] = [];
  for (const decl of declarations) {
    const colonIdx = decl.indexOf(':');
    if (colonIdx <= 0) continue;
    const prop = decl.slice(0, colonIdx).trim().toLowerCase();
    const val = decl.slice(colonIdx + 1).trim();
    if (!/^[a-z-]+$/.test(prop) || !val) continue;

    // Block all CSS scripting/external loading vectors
    if (
      /url\s*\(|expression\s*\(|@import|-moz-binding|behavior|javascript:|vbscript:|data:/i.test(
        val
      )
    ) {
      continue;
    }
    safeDecls.push(`${prop}: ${val}`);
  }

  return safeDecls.length > 0 ? safeDecls.join('; ') : null;
}

function sanitizeSvgAttribute(
  rawName: string,
  rawValue: string
): { name: string; value: string } | null {
  const lowerName = rawName.trim().toLowerCase();
  if (!lowerName || lowerName.startsWith('on')) {
    return null;
  }
  if (!ALLOWED_SVG_ATTRS.has(lowerName)) {
    return null;
  }

  const trimmedVal = rawValue.trim();

  if (lowerName === 'href' || lowerName === 'xlink:href') {
    if (!LOCAL_FRAGMENT_REF_REGEX.test(trimmedVal)) {
      return null;
    }
    return { name: lowerName, value: trimmedVal };
  }

  if (lowerName === 'xmlns' && trimmedVal !== 'http://www.w3.org/2000/svg') {
    return null;
  }

  if (lowerName === 'xmlns:xlink' && trimmedVal !== 'http://www.w3.org/1999/xlink') {
    return null;
  }

  if (lowerName === 'style') {
    const safeStyle = sanitizeInlineStyle(trimmedVal);
    return safeStyle ? { name: 'style', value: safeStyle } : null;
  }

  if (/url\s*\(/i.test(trimmedVal)) {
    if (!SAFE_LOCAL_URL_FUNC_REGEX.test(trimmedVal)) {
      return null;
    }
  }

  if (/(?:javascript|vbscript|data):/i.test(trimmedVal)) {
    return null;
  }

  return {
    name: CANONICAL_ATTR_CASING[lowerName] || lowerName,
    value: trimmedVal,
  };
}

function parseAttributes(attrSource: string): string {
  const result: string[] = [];
  const attrRegex =
    /([A-Za-z_:][A-Za-z0-9_.:-]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match: RegExpExecArray | null;

  while ((match = attrRegex.exec(attrSource)) !== null) {
    const attrName = match[1];
    const attrVal = match[2] ?? match[3] ?? match[4] ?? '';
    const sanitized = sanitizeSvgAttribute(attrName, attrVal);
    if (sanitized) {
      result.push(`${sanitized.name}="${escapeXmlAttr(sanitized.value)}"`);
    }
  }

  return result.length > 0 ? ` ${result.join(' ')}` : '';
}

export interface SanitizeSvgResult {
  valid: boolean;
  svg: string;
  strippedUnsafeContent: boolean;
}

/**
 * Sanitizes untrusted/AI-generated SVG markup into safe, inert vector markup.
 */
export function sanitizeSvgContent(rawInput: string): SanitizeSvgResult {
  const unwrapped = unwrapSvgCodeFence(rawInput);
  if (!unwrapped) {
    return { valid: false, svg: '', strippedUnsafeContent: false };
  }

  // Strip XML prologs, DOCTYPE/ENTITY, comments, and CDATA sections first
  let strippedUnsafeContent = false;
  let working = unwrapped
    .replace(/<\?[\s\S]*?\?>/gi, () => {
      strippedUnsafeContent = true;
      return '';
    })
    .replace(/<!DOCTYPE[\s\S]*?>/gi, () => {
      strippedUnsafeContent = true;
      return '';
    })
    .replace(/<!ENTITY[\s\S]*?>/gi, () => {
      strippedUnsafeContent = true;
      return '';
    })
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/gi, () => {
      strippedUnsafeContent = true;
      return '';
    })
    .replace(/<!--[\s\S]*?-->/g, '');

  const svgStart = working.search(/<svg(?:\s|>|\/)/i);
  const svgEnd = working.toLowerCase().lastIndexOf('</svg>');
  if (svgStart === -1 || svgEnd === -1 || svgEnd <= svgStart) {
    return { valid: false, svg: '', strippedUnsafeContent };
  }
  working = working.slice(svgStart, svgEnd + '</svg>'.length);

  // Tokenize tags vs text nodes and filter through strict element/attribute allowlists
  const tokenRegex = /<\/?([A-Za-z][A-Za-z0-9:_-]*)([^<>]*?)(\/?)>/g;
  const outputChunks: string[] = [];
  let cursor = 0;
  let blockedDepth = 0;
  const blockedTagStack: string[] = [];
  let foundRootSvg = false;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(working)) !== null) {
    const fullMatch = match[0];
    const isClosing = fullMatch.startsWith('</');
    const rawTagName = match[1];
    const lowerTag = rawTagName.toLowerCase();
    const attrSource = match[2] || '';
    const isSelfClosing = match[3] === '/';

    if (match.index > cursor && blockedDepth === 0) {
      outputChunks.push(escapeHtmlText(working.slice(cursor, match.index)));
    }
    cursor = match.index + fullMatch.length;

    if (STRIP_SUBTREE_TAGS.has(lowerTag)) {
      strippedUnsafeContent = true;
      if (isClosing) {
        if (blockedDepth > 0 && blockedTagStack[blockedTagStack.length - 1] === lowerTag) {
          blockedTagStack.pop();
          blockedDepth--;
        }
      } else if (!isSelfClosing) {
        blockedTagStack.push(lowerTag);
        blockedDepth++;
      }
      continue;
    }

    if (blockedDepth > 0) {
      continue;
    }

    if (!ALLOWED_SVG_TAGS.has(lowerTag)) {
      strippedUnsafeContent = true;
      continue;
    }

    const canonicalTag = CANONICAL_TAG_CASING[lowerTag] || lowerTag;
    if (isClosing) {
      outputChunks.push(`</${canonicalTag}>`);
    } else {
      if (lowerTag === 'svg') {
        foundRootSvg = true;
      }
      const safeAttrs = parseAttributes(attrSource);
      if (lowerTag === 'svg' && !/\bxmlns=/.test(safeAttrs)) {
        outputChunks.push(
          `<svg xmlns="http://www.w3.org/2000/svg"${safeAttrs}${isSelfClosing ? ' />' : '>'}`
        );
      } else {
        outputChunks.push(`<${canonicalTag}${safeAttrs}${isSelfClosing ? ' />' : '>'}`);
      }
    }
  }

  if (cursor < working.length && blockedDepth === 0) {
    outputChunks.push(escapeHtmlText(working.slice(cursor)));
  }

  const sanitizedSvg = outputChunks.join('').trim();
  const hasRootSvg =
    foundRootSvg && /^<svg[\s>]/i.test(sanitizedSvg) && /<\/svg>$/i.test(sanitizedSvg);

  return {
    valid: hasRootSvg,
    svg: hasRootSvg ? sanitizedSvg : '',
    strippedUnsafeContent,
  };
}

/**
 * Wraps sanitized SVG inside an inert HTML5 document designed for an
 * `<iframe sandbox="" srcDoc={...} />` container with strict CSP.
 */
export function buildSandboxedSvgSrcDoc(sanitizedSvg: string, zoomLevel: number = 1): string {
  const clampedZoom = Number.isFinite(zoomLevel) ? Math.min(2.5, Math.max(0.4, zoomLevel)) : 1;
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; script-src 'none'; font-src 'none'; connect-src 'none'; frame-src 'none'; object-src 'none';" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 100%;
      height: 100%;
      background: #ffffff;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: auto;
    }
    .svg-stage {
      transform: scale(${clampedZoom});
      transform-origin: center center;
      transition: transform 0.15s ease;
      max-width: 100%;
      max-height: 100%;
      padding: 16px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    svg {
      max-width: 100%;
      height: auto;
      display: block;
    }
  </style>
</head>
<body>
  <div class="svg-stage">${sanitizedSvg}</div>
</body>
</html>`;
}
