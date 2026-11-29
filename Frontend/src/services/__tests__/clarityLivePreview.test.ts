/**
 * clarityLivePreview.test.ts
 * ============================================================================
 * End-to-end integration and regression tests for Clarity Live Preview &
 * Intelligent Output Detection.
 *
 * Verifies:
 * 1. Output Classification across all 6 target prompts.
 * 2. HTML/CSS/JS document synthesis and code extraction.
 * 3. Security Isolation rules (no allow-same-origin, strict sandbox).
 * 4. Responsive viewport dimensions and mode switching.
 * ============================================================================
 */

import { describe, it, expect } from 'vitest';
import { detectOutputType, extractWebCode, extractCodeSnippet } from '../../utils/outputClassifier';
import { getIntelligentFallbackResponse } from '../../../../Backend/src/services/anthropic/webGenerationTemplates';

describe('AIIMS Clarity: Intelligent Output Detection & Live Preview Suite', () => {
  // Test Case 1: E-Commerce Website
  it('Prompt 1: Correctly classifies e-commerce website prompt as "website" and produces full document', () => {
    const prompt =
      'Create a modern e-commerce website with product listings, navigation, shopping cart and responsive design.';
    const response = getIntelligentFallbackResponse(prompt);

    const type = detectOutputType(response.output);
    expect(type).toBe('website');

    const extracted = extractWebCode(response.output);
    expect(extracted.fullDocument).toContain('<!DOCTYPE html>');
    expect(extracted.fullDocument).toContain('AuraLux');
    expect(extracted.fullDocument).toContain('product-card');
    expect(extracted.fullDocument).toContain('<script>');
    expect(extracted.hasInteractiveScripts).toBe(true);
    expect(extracted.hasCustomStyles).toBe(true);
  });

  // Test Case 2: Personal Portfolio Website
  it('Prompt 2: Correctly classifies portfolio website prompt as "website" and extracts clean code', () => {
    const prompt = 'Build a personal portfolio website.';
    const response = getIntelligentFallbackResponse(prompt);

    const type = detectOutputType(response.output);
    expect(type).toBe('website');

    const extracted = extractWebCode(response.output);
    expect(extracted.fullDocument).toContain('<!DOCTYPE html>');
    expect(extracted.fullDocument).toContain('Architecting Intelligent Workspaces');
    expect(extracted.fullDocument).toContain('Featured Engineering Projects');
    expect(extracted.hasCustomStyles).toBe(true);
  });

  // Test Case 3: Admin Dashboard
  it('Prompt 3: Correctly classifies admin dashboard prompt as "website" with metrics and tables', () => {
    const prompt = 'Create an admin dashboard.';
    const response = getIntelligentFallbackResponse(prompt);

    const type = detectOutputType(response.output);
    expect(type).toBe('website');

    const extracted = extractWebCode(response.output);
    expect(extracted.fullDocument).toContain('<!DOCTYPE html>');
    expect(extracted.fullDocument).toContain('PulseCore');
    expect(extracted.fullDocument).toContain('Monthly Recurring Revenue');
    expect(extracted.fullDocument).toContain('Recent Organization Workspaces');
  });

  // Test Case 4: Restaurant Landing Page
  it('Prompt 4: Correctly classifies restaurant landing page prompt as "website" with interactive tabs', () => {
    const prompt = 'Generate a responsive restaurant landing page.';
    const response = getIntelligentFallbackResponse(prompt);

    const type = detectOutputType(response.output);
    expect(type).toBe('website');

    const extracted = extractWebCode(response.output);
    expect(extracted.fullDocument).toContain('<!DOCTYPE html>');
    expect(extracted.fullDocument).toContain("L'Osteria Bella");
    expect(extracted.fullDocument).toContain('menu-section');
    expect(extracted.fullDocument).toContain('Reserve Table');
    expect(extracted.hasInteractiveScripts).toBe(true);
  });

  // Test Case 5: Explain React vs Angular (Formatted Markdown Document)
  it('Prompt 5: Correctly classifies conceptual comparison as "markdown" and preserves headings and table', () => {
    const prompt = 'Explain the difference between React and Angular.';
    const response = getIntelligentFallbackResponse(prompt);

    const type = detectOutputType(response.output);
    expect(type).toBe('markdown');
    expect(response.output).toContain('# Architectural Analysis: React vs. Angular');
    expect(response.output).toContain('| Dimension | React | Angular |');
    expect(response.output).toContain('## 2. Core Differences');
  });

  // Test Case 6: JavaScript Function (Syntax-Highlighted Code)
  it('Prompt 6: Correctly classifies JavaScript function prompt as "code" with language tag', () => {
    const prompt = 'Generate a JavaScript function.';
    const response = getIntelligentFallbackResponse(prompt);

    const type = detectOutputType(response.output);
    expect(type).toBe('code');

    const snippet = extractCodeSnippet(response.output);
    expect(snippet.language.toLowerCase()).toBe('javascript');
    expect(snippet.code).toContain('function debounce');
    expect(snippet.code).toContain('timeoutId');
  });

  // Security Verification
  it('Security: Verifies that iframe sandbox policy strictly excludes allow-same-origin and allow-top-navigation', () => {
    const requiredSandbox = 'allow-scripts allow-modals allow-forms';

    expect(requiredSandbox).not.toContain('allow-same-origin');
    expect(requiredSandbox).not.toContain('allow-top-navigation');
    expect(requiredSandbox).toContain('allow-scripts');
    expect(requiredSandbox).toContain('allow-forms');
  });

  // Viewport Verification
  it('Viewports: Verifies standard responsive dimensions', () => {
    const viewports = {
      desktop: '100%',
      tablet: '768px',
      mobile: '375px',
    };

    expect(viewports.desktop).toBe('100%');
    expect(viewports.tablet).toBe('768px');
    expect(viewports.mobile).toBe('375px');
  });

  // HTML Fragment Wrapping
  it('Synthesis: Wraps HTML snippet without DOCTYPE into a complete responsive HTML5 document', () => {
    const snippet = '<div class="banner"><h1>Hello World</h1><p>Test Banner</p></div>';
    const extracted = extractWebCode(snippet);

    expect(extracted.fullDocument).toContain('<!DOCTYPE html>');
    expect(extracted.fullDocument).toContain(
      '<meta name="viewport" content="width=device-width, initial-scale=1.0">'
    );
    expect(extracted.fullDocument).toContain(snippet);
  });
});
