/**
 * sentry.test.ts
 * =========================================================
 * Error Monitoring & Sentry Data Scrubbing Test Suite
 *
 * Verifies that:
 *  1. Sentry is disabled when SENTRY_DSN is not configured
 *  2. scrubSentryEvent strictly strips user IP, email, username
 *  3. scrubSentryEvent strips authorization headers, cookies, and auth tokens
 *  4. Sensitive metadata is passed through redaction
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import type { Request } from 'express';
import {
  isSentryEnabled,
  scrubSentryEvent,
  sanitizeSentryUrl,
  captureException,
  captureMessage,
} from '../../utils/sentry';

describe('Error Monitoring & Sentry Integration Suite', () => {
  const originalDsn = process.env.SENTRY_DSN;

  afterEach(() => {
    if (originalDsn === undefined) {
      delete process.env.SENTRY_DSN;
    } else {
      process.env.SENTRY_DSN = originalDsn;
    }
    vi.unstubAllGlobals();
    vi.resetModules();
    vi.restoreAllMocks();
  });

  it('is disabled by default when SENTRY_DSN is absent', () => {
    expect(isSentryEnabled()).toBe(false);
  });

  it('captureException and captureMessage resolve safely without errors when disabled', async () => {
    await expect(captureException(new Error('Test failure'))).resolves.not.toThrow();
    await expect(captureMessage('Test info message', 'info')).resolves.not.toThrow();
  });

  it('scrubs user personal data (IP address, email, username) from Sentry events', () => {
    const rawEvent = {
      event_id: 'test-event-1',
      user: {
        id: 'usr_12345',
        ip_address: '192.168.1.100',
        email: 'alex.student@aiims.edu',
        username: 'alex_ai',
      },
    };

    const scrubbed = scrubSentryEvent(rawEvent);

    expect(scrubbed.user.ip_address).toBeUndefined();
    expect(scrubbed.user.email).toBeUndefined();
    expect(scrubbed.user.username).toBeUndefined();
    expect(scrubbed.user.id).toBe('[ANONYMIZED_USER_ID]');
  });

  it('scrubs URL query parameters/fragments, query_string, authorization headers, cookies, and request tokens from Sentry events', () => {
    const rawEvent = {
      event_id: 'test-event-2',
      request: {
        url: 'https://api.aiims.edu/auth/reset?token=secret-reset-123&email=alex@example.com#frag-secret',
        query_string: 'token=secret-reset-123',
        method: 'POST',
        headers: {
          Authorization: 'Bearer secret-jwt-token-12345',
          Cookie: 'aiims_token=cookie-jwt-secret-val',
          'x-auth-token': 'token-xyz',
          'X-CSRF-Token': 'csrf-secret',
          'X-API-Key': 'api-key-secret',
          'content-type': 'application/json',
        },
        cookies: {
          aiims_token: 'cookie-jwt-secret-val',
        },
        data: {
          email: 'alex@example.com',
          password: 'SecretPassword99!',
        },
      },
    };

    const scrubbed = scrubSentryEvent(rawEvent);

    expect(scrubbed.request.url).toBe('https://api.aiims.edu/auth/reset');
    expect(scrubbed.request.query_string).toBeUndefined();
    expect(scrubbed.request.headers.Authorization).toBeUndefined();
    expect(scrubbed.request.headers.Cookie).toBeUndefined();
    expect(scrubbed.request.headers['x-auth-token']).toBeUndefined();
    expect(scrubbed.request.headers['X-CSRF-Token']).toBeUndefined();
    expect(scrubbed.request.headers['X-API-Key']).toBeUndefined();
    expect(scrubbed.request.headers['content-type']).toBe('application/json');
    expect(scrubbed.request.cookies).toBeUndefined();
    expect(scrubbed.request.data.password).toBe('[REDACTED]');
    expect(sanitizeSentryUrl('/api/reset?code=123456#token=abc')).toBe('/api/reset');
  });

  it('captures Express request using safe req.path without query parameters from req.originalUrl or req.url, handling circular extra metadata', async () => {
    process.env.SENTRY_DSN = 'https://pub123@sentry.example.com/42';
    vi.resetModules();

    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ id: 'ok' }), { status: 200 })
    );
    vi.stubGlobal('fetch', fetchMock);

    const freshSentry = await import('../../utils/sentry');
    expect(freshSentry.isSentryEnabled()).toBe(true);

    const circularExtra: Record<string, unknown> = { route: 'admin-tasks' };
    circularExtra.self = circularExtra;

    const mockReq = {
      baseUrl: '/api/admin',
      path: '/tasks',
      originalUrl: '/api/admin/tasks?secret=topsecret&token=Bearer123',
      url: '/tasks?secret=topsecret&token=Bearer123',
      method: 'GET',
      headers: {
        authorization: 'Bearer jwt-secret',
        host: 'api.aiims.test',
      },
    } as unknown as Request;

    await freshSentry.captureException(new Error('DB failure'), {
      req: mockReq,
      extra: circularExtra,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const callArgs = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const sentPayload = JSON.parse(String(callArgs[1].body)) as {
      request: { url: string; headers: Record<string, string> };
      extra: { route: string; self: string };
    };

    expect(sentPayload.request.url).toBe('/api/admin/tasks');
    expect(sentPayload.request.url).not.toContain('topsecret');
    expect(sentPayload.request.headers.authorization).toBeUndefined();
    expect(sentPayload.extra.route).toBe('admin-tasks');
    expect(sentPayload.extra.self).toBe('[CIRCULAR]');
  });
});
