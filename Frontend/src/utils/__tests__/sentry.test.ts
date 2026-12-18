import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  sanitizeFrontendSentryUrl,
  sanitizeSentryContext,
  buildFrontendSentryEvent,
} from '../sentry';

describe('Phase 4 Regression: Frontend Sentry URL & Circular Context Sanitization', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.resetModules();
    vi.restoreAllMocks();
  });

  it('strips query parameters and hash fragments from browser URLs while keeping origin and path', () => {
    expect(
      sanitizeFrontendSentryUrl(
        'https://app.aiims.edu/reset-password?token=secret123&email=alex@example.com#access_token=jwtpart'
      )
    ).toBe('https://app.aiims.edu/reset-password');

    expect(
      sanitizeFrontendSentryUrl('/verify-email?code=999999&user=alex@example.com#section')
    ).toBe('/verify-email');
  });

  it('handles circular references, BigInt, throwing getters, and sensitive keys without dropping the event', () => {
    const circular: Record<string, unknown> = {
      screen: 'FocusScreen',
      token: 'opaque-secret-token',
      password: 'UserPassword123!',
      message: 'Contact alex@aiims.edu with Bearer mySecretTokenValue',
    };
    circular.self = circular;
    Object.defineProperty(circular, 'badGetter', {
      enumerable: true,
      get() {
        throw new Error('getter crashed');
      },
    });

    const event = buildFrontendSentryEvent(
      new Error('Failed request for alex@aiims.edu'),
      {
        metadata: circular,
        bigCount: BigInt(42),
      },
      'https://app.aiims.edu/focus?inviteToken=secret-xyz#frag'
    );

    expect((event.request as { url: string }).url).toBe('https://app.aiims.edu/focus');
    const serialized = JSON.stringify(event);
    expect(serialized).not.toContain('secret-xyz');
    expect(serialized).not.toContain('#frag');
    expect(serialized).not.toContain('opaque-secret-token');
    expect(serialized).not.toContain('UserPassword123!');
    expect(serialized).not.toContain('alex@aiims.edu');
    expect(serialized).not.toContain('mySecretTokenValue');

    const extra = event.extra as {
      metadata: {
        screen: string;
        token: string;
        password: string;
        self: string;
        badGetter: string;
      };
      bigCount: string;
    };
    expect(extra.metadata.screen).toBe('FocusScreen');
    expect(extra.metadata.token).toBe('[REDACTED]');
    expect(extra.metadata.password).toBe('[REDACTED]');
    expect(extra.metadata.self).toBe('[CIRCULAR]');
    expect(extra.metadata.badGetter).toBe('[UNSERIALIZABLE]');
    expect(extra.bigCount).toBe('42');
    expect(sanitizeSentryContext(null)).toBeNull();
  });

  it('captureFrontendError still sends event via fetch when enabled even with circular context', async () => {
    vi.stubGlobal('window', {
      location: {
        href: 'https://app.aiims.edu/clarity?token=secret-query-val#frag-token',
      },
      addEventListener: vi.fn(),
    });
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ id: 'ok' }), { status: 200 })
    );
    vi.stubGlobal('fetch', fetchMock);

    const { captureFrontendError } = await import('../sentry');

    const circ: Record<string, unknown> = { stage: 'Clarity' };
    circ.loop = circ;

    await captureFrontendError(
      new Error('Boom'),
      { detail: circ },
      { dsn: 'https://pub456@sentry.example.com/99' }
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const callArgs = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(callArgs[0]).toBe('https://sentry.example.com/api/99/store/');
    const body = JSON.parse(String(callArgs[1].body)) as {
      request: { url: string };
      extra: { detail: { stage: string; loop: string } };
    };
    expect(body.request.url).toBe('https://app.aiims.edu/clarity');
    expect(body.request.url).not.toContain('secret-query-val');
    expect(body.request.url).not.toContain('frag-token');
    expect(body.extra.detail.stage).toBe('Clarity');
    expect(body.extra.detail.loop).toBe('[CIRCULAR]');
  });
});
