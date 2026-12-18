/**
 * previewAndUrlSecurity.test.ts
 * ============================================================================
 * Automated P0 security test suite verifying:
 * 1. HTML preview sandbox isolation (no same-origin blob: top-level windows).
 * 2. Strict SVG sanitization (blocks active content, preserves valid vectors).
 * 3. Safe sandboxed SVG srcDoc generation and absence of dangerouslySetInnerHTML.
 * 4. URL & scheme validation across links, images, attachments, and previews.
 * ============================================================================
 */

import fs from 'fs';
import path from 'path';
import { describe, it, expect } from 'vitest';
import { sanitizeSvgContent, buildSandboxedSvgSrcDoc } from '../../utils/svgSanitizer';
import {
  sanitizeHttpUrl,
  sanitizeExternalNavigationUrl,
  sanitizeInternalOrHttpUrl,
  sanitizeImageSrc,
} from '../../utils/urlSecurity';
import { detectOutputType } from '../../utils/outputClassifier';
import { LIVE_PREVIEW_SANDBOX_POLICY } from '../../components/preview/LivePreview';

describe('AIIMS P0 Security: HTML Preview & Sandbox Isolation', () => {
  it('enforces sandbox without allow-same-origin or allow-top-navigation in LivePreview', () => {
    expect(LIVE_PREVIEW_SANDBOX_POLICY).toContain('allow-scripts');
    expect(LIVE_PREVIEW_SANDBOX_POLICY).toContain('allow-forms');
    expect(LIVE_PREVIEW_SANDBOX_POLICY).not.toContain('allow-same-origin');
    expect(LIVE_PREVIEW_SANDBOX_POLICY).not.toContain('allow-top-navigation');
  });

  it('does not open untrusted text/html Blob documents via window.open in OutputRenderer', () => {
    const rendererSource = fs.readFileSync(
      path.resolve(__dirname, '../../components/preview/OutputRenderer.tsx'),
      'utf8'
    );
    expect(rendererSource).not.toContain("type: 'text/html");
    expect(rendererSource).not.toContain('URL.createObjectURL(');
    expect(rendererSource).toContain('sanitizeExternalNavigationUrl');
    expect(rendererSource).toContain('sanitizeImageSrc');
  });
});

describe('AIIMS P0 Security: SVG Sanitization & Sandboxed Rendering', () => {
  it('removes dangerouslySetInnerHTML and renders SVG via empty-sandbox iframe in SvgPreview', () => {
    const svgPreviewSource = fs.readFileSync(
      path.resolve(__dirname, '../../components/preview/SvgPreview.tsx'),
      'utf8'
    );
    expect(svgPreviewSource).not.toContain('dangerouslySetInnerHTML');
    expect(svgPreviewSource).toContain('sandbox=""');
    expect(svgPreviewSource).toContain('sanitizeSvgContent');
    expect(svgPreviewSource).toContain('buildSandboxedSvgSrcDoc');
  });

  it('strips scripts, event handlers, foreignObject, external hrefs, and dangerous CSS from malicious SVG', () => {
    const maliciousSvg = `\`\`\`svg
<?xml version="1.0"?>
<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>
<svg viewBox="0 0 200 200" onload="alert('xss')" onclick="fetch('/api/auth/me')">
  <script>alert('script-xss')</script>
  <foreignObject width="100" height="100"><body xmlns="http://www.w3.org/1999/xhtml"><script>alert(1)</script></body></foreignObject>
  <iframe src="https://evil.example"></iframe>
  <a href="javascript:alert(1)"><text x="10" y="20">Click</text></a>
  <use xlink:href="https://evil.example/payload.svg#icon" />
  <use href="javascript:alert(2)" />
  <rect x="10" y="10" width="80" height="80" fill="#4f46e5" onmouseover="alert(3)" style="fill: blue; background: url(javascript:alert(4)); behavior: url(xss.htc)" />
  <animate attributeName="href" to="javascript:alert(5)" />
</svg>
\`\`\``;

    const result = sanitizeSvgContent(maliciousSvg);
    expect(result.valid).toBe(true);
    expect(result.strippedUnsafeContent).toBe(true);
    expect(result.svg.toLowerCase()).not.toContain('<script');
    expect(result.svg.toLowerCase()).not.toContain('foreignobject');
    expect(result.svg.toLowerCase()).not.toContain('<iframe');
    expect(result.svg.toLowerCase()).not.toContain('onload');
    expect(result.svg.toLowerCase()).not.toContain('onclick');
    expect(result.svg.toLowerCase()).not.toContain('onmouseover');
    expect(result.svg.toLowerCase()).not.toContain('javascript:');
    expect(result.svg.toLowerCase()).not.toContain('evil.example');
    expect(result.svg.toLowerCase()).not.toContain('<!doctype');
    expect(result.svg.toLowerCase()).not.toContain('<animate');
    expect(result.svg).toContain('<rect');
    expect(result.svg).toContain('fill="#4f46e5"');
  });

  it('preserves legitimate SVG vector geometry, gradients, local fragment refs, and text', () => {
    const validSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80" width="120" height="80">
  <defs>
    <linearGradient id="aiimsGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#6366f1" />
      <stop offset="100%" stop-color="#2563eb" />
    </linearGradient>
  </defs>
  <rect x="5" y="5" width="110" height="70" rx="8" fill="url(#aiimsGrad)" />
  <circle cx="60" cy="40" r="18" fill="#ffffff" />
  <use href="#aiimsGrad" />
  <text x="60" y="45" text-anchor="middle" font-size="14" fill="#0f172a">AIIMS</text>
</svg>`;

    const result = sanitizeSvgContent(validSvg);
    expect(result.valid).toBe(true);
    expect(result.svg).toContain('viewBox="0 0 120 80"');
    expect(result.svg).toContain('<linearGradient');
    expect(result.svg).toContain('fill="url(#aiimsGrad)"');
    expect(result.svg).toContain('href="#aiimsGrad"');
    expect(result.svg).toContain('<circle');
    expect(result.svg).toContain('AIIMS</text>');

    const srcDoc = buildSandboxedSvgSrcDoc(result.svg, 1.2);
    expect(srcDoc).toContain("script-src 'none'");
    expect(srcDoc).toContain('scale(1.2)');
  });

  it('rejects non-SVG HTML payloads cleanly', () => {
    const htmlPayload = '<div><img src=x onerror=alert(1)></div>';
    const result = sanitizeSvgContent(htmlPayload);
    expect(result.valid).toBe(false);
    expect(result.svg).toBe('');
  });
});

describe('AIIMS P0 Security: URL & Scheme Validation', () => {
  it('allows valid http/https external links and rejects dangerous or malformed URLs', () => {
    expect(sanitizeHttpUrl('https://docs.anthropic.com/en/docs')).toBe(
      'https://docs.anthropic.com/en/docs'
    );
    expect(sanitizeHttpUrl('http://localhost:3000/resource')).toBe(
      'http://localhost:3000/resource'
    );
    expect(sanitizeExternalNavigationUrl('javascript:alert(document.cookie)')).toBeNull();
    expect(sanitizeExternalNavigationUrl('JAVASCRIPT:alert(1)')).toBeNull();
    expect(sanitizeExternalNavigationUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(sanitizeExternalNavigationUrl('vbscript:msgbox(1)')).toBeNull();
    expect(sanitizeExternalNavigationUrl('file:///etc/passwd')).toBeNull();
    expect(sanitizeExternalNavigationUrl('blob:https://aiims.app/123')).toBeNull();
    expect(sanitizeExternalNavigationUrl('https://user:pass@example.com')).toBeNull();
    expect(sanitizeExternalNavigationUrl('not a valid url')).toBeNull();
  });

  it('validates internal attachment/material paths and blocks path traversal or protocol-relative URLs', () => {
    expect(sanitizeInternalOrHttpUrl('/api/clarity/materials/mat-123/file')).toBe(
      '/api/clarity/materials/mat-123/file'
    );
    expect(
      sanitizeInternalOrHttpUrl('/api/focus/attachments/focus-attachments%2Fu1%2Fa1%2Fnotes.pdf')
    ).toBe('/api/focus/attachments/focus-attachments%2Fu1%2Fa1%2Fnotes.pdf');

    expect(sanitizeInternalOrHttpUrl('/api/clarity/materials/../admin/secret')).toBeNull();
    expect(sanitizeInternalOrHttpUrl('//evil.example.com/payload.pdf')).toBeNull();
    expect(sanitizeInternalOrHttpUrl('/api/admin/users')).toBeNull();
    expect(sanitizeInternalOrHttpUrl('javascript:alert(1)')).toBeNull();
  });

  it('restricts ImagePreview sources to safe http(s), whitelisted API paths, or raster data URIs', () => {
    expect(sanitizeImageSrc('https://images.unsplash.com/photo-123.png')).toBe(
      'https://images.unsplash.com/photo-123.png'
    );
    expect(sanitizeImageSrc('data:image/png;base64,iVBORw0KGgo=')).toBe(
      'data:image/png;base64,iVBORw0KGgo='
    );

    expect(sanitizeImageSrc('data:image/svg+xml;base64,PHN2Zy8+')).toBeNull();
    expect(sanitizeImageSrc('data:text/html;base64,PHNjcmlwdD4=')).toBeNull();
    expect(sanitizeImageSrc('javascript:alert(1)')).toBeNull();
    expect(sanitizeImageSrc('blob:https://aiims.app/xyz')).toBeNull();
  });

  it('refuses dangerous schemes in detectOutputType even when expectedOutputType is image', () => {
    expect(detectOutputType('javascript:alert(1)', 'image')).toBe('text');
    expect(detectOutputType('data:image/svg+xml;base64,PHN2Zz4=', 'image')).toBe('text');
    expect(detectOutputType('https://example.com/diagram.png', 'image')).toBe('image');
    expect(detectOutputType('data:image/png;base64,AAAA', 'image')).toBe('image');
  });
});
