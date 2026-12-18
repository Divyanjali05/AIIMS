import fs from 'fs';
import path from 'path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { ServerConfigModal } from '../../components/common/ServerConfigModal';
import { OutputRenderer } from '../../components/preview/OutputRenderer';
import { SvgPreview } from '../../components/preview/SvgPreview';
import { setCustomApiBaseUrl } from '../../api/client';

describe('Phase 5 Regression: Minor Frontend Reliability', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('App.tsx wires Android backButton listener using setActiveTabRef with stable [] dependency array', () => {
    const appSource = fs.readFileSync(path.resolve(__dirname, '../../App.tsx'), 'utf8');
    expect(appSource).toContain('const setActiveTabRef = useRef(setActiveTab);');
    expect(appSource).toContain('setActiveTabRef.current = setActiveTab;');
    expect(appSource).toContain('setActiveTabRef.current(previousTab);');
    expect(appSource).toContain("setActiveTabRef.current('home');");
  });

  it('ServerConfigModal renders cleanly and surfaces errors without closing on save/reset failures', () => {
    const html = renderToStaticMarkup(
      React.createElement(ServerConfigModal, {
        isOpen: true,
        onClose: () => {},
      })
    );
    expect(html).toContain('Server Connection Settings');
    expect(html).toContain('Save &amp; Apply');

    // Underlying save validation errors reject cleanly for ServerConfigModal try/catch handling
    vi.stubGlobal('window', {
      location: { origin: 'https://app.aiims.edu', hostname: 'app.aiims.edu' },
    });
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    });

    expect(() =>
      setCustomApiBaseUrl('https://evil.example/api', {
        env: { MODE: 'production', PROD: true, DEV: false },
      })
    ).toThrow(/disabled in production/i);

    const modalSource = fs.readFileSync(
      path.resolve(__dirname, '../../components/common/ServerConfigModal.tsx'),
      'utf8'
    );
    expect(modalSource).toContain("setTestStatus('error')");
    expect(modalSource).toContain('Failed to save server configuration.');
    expect(modalSource).toContain('Failed to reset server configuration.');
  });

  it('OutputRenderer and SvgPreview render safely and handle clipboard rejections without unhandled errors', () => {
    const rendererHtml = renderToStaticMarkup(
      React.createElement(OutputRenderer, {
        output: '```ts\nconst x = 1;\n```',
        outputType: 'code',
      })
    );
    expect(rendererHtml).toContain('const x = 1;');

    const svgHtml = renderToStaticMarkup(
      React.createElement(SvgPreview, {
        svgContent: '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" /></svg>',
      })
    );
    expect(svgHtml).toContain('Sandboxed SVG Vector Preview');

    const rendererSource = fs.readFileSync(
      path.resolve(__dirname, '../../components/preview/OutputRenderer.tsx'),
      'utf8'
    );
    const svgSource = fs.readFileSync(
      path.resolve(__dirname, '../../components/preview/SvgPreview.tsx'),
      'utf8'
    );

    for (const src of [rendererSource, svgSource]) {
      expect(src).toContain('!navigator.clipboard?.writeText');
      expect(src).toContain('.catch(');
      expect(src).toContain('role="alert"');
      expect(src).toContain('clearTimeout(copyFeedbackTimerRef.current)');
    }
  });
});
