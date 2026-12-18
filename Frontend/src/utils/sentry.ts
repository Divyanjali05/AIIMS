/**
 * sentry.ts
 * =========================================================
 * Production Error Monitoring (Optional Sentry Hooks for Frontend)
 *
 * Enabled ONLY when VITE_SENTRY_DSN environment variable is configured.
 * Automatically scrubs personal data (passwords, tokens, emails) before transmission.
 */

interface ParsedDsn {
  publicKey: string;
  host: string;
  projectId: string;
  endpoint: string;
}

const parseDsn = (dsn: string): ParsedDsn | null => {
  try {
    const url = new URL(dsn);
    const publicKey = url.username;
    const host = url.host;
    const pathParts = url.pathname.split('/').filter(Boolean);
    const projectId = pathParts[0];

    if (!publicKey || !host || !projectId) {
      return null;
    }

    return {
      publicKey,
      host,
      projectId,
      endpoint: `${url.protocol}//${host}/api/${projectId}/store/`,
    };
  } catch {
    return null;
  }
};

const dsnString = (
  (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_SENTRY_DSN || ''
).trim();
const parsedDsn = dsnString ? parseDsn(dsnString) : null;
const isEnabled = Boolean(parsedDsn);

const resolveRuntimeDsn = (overrideDsn?: string): ParsedDsn | null => {
  if (typeof overrideDsn === 'string' && overrideDsn.trim()) {
    return parseDsn(overrideDsn.trim());
  }
  const liveEnvDsn = (
    (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_SENTRY_DSN || ''
  ).trim();
  return liveEnvDsn ? parseDsn(liveEnvDsn) : parsedDsn;
};

const SENSITIVE_KEY_PATTERN =
  /password|token|secret|authorization|apikey|api_key|cookie|jwt|credential/i;

const scrubText = (text: string): string => {
  return text
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[REDACTED_EMAIL]')
    .replace(/Bearer\s+[a-zA-Z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
    .replace(/eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]*/g, '[REDACTED_JWT]');
};

/**
 * Strips query strings and hash fragments from browser URLs before attaching to Sentry payloads.
 */
export function sanitizeFrontendSentryUrl(rawUrl: string): string {
  const raw = String(rawUrl || '').trim();
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    return scrubText(`${parsed.origin}${parsed.pathname}`);
  } catch {
    return scrubText(raw.split('?')[0].split('#')[0]);
  }
}

/**
 * Safely scrubs context objects with circular reference, getter, and BigInt protection
 * so a malformed extra context value never drops the whole Sentry error report.
 */
export function sanitizeSentryContext(
  value: unknown,
  seen: WeakSet<object> = new WeakSet(),
  depth: number = 0
): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    return scrubText(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (typeof value === 'function' || typeof value === 'symbol') {
    return `[${typeof value}]`;
  }
  if (depth > 8) {
    return '[MAX_DEPTH]';
  }
  if (typeof value === 'object') {
    if (value instanceof Date) {
      return Number.isNaN(value.getTime()) ? '[INVALID_DATE]' : value.toISOString();
    }
    if (seen.has(value)) {
      return '[CIRCULAR]';
    }
    seen.add(value);

    if (value instanceof Error) {
      return {
        name: value.name,
        message: scrubText(value.message || ''),
      };
    }

    if (Array.isArray(value)) {
      return value.map((item) => sanitizeSentryContext(item, seen, depth + 1));
    }

    const cleaned: Record<string, unknown> = {};
    let keys: string[] = [];
    try {
      keys = Object.keys(value as Record<string, unknown>);
    } catch {
      return '[UNSERIALIZABLE_OBJECT]';
    }

    for (const key of keys) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        cleaned[key] = '[REDACTED]';
        continue;
      }
      try {
        cleaned[key] = sanitizeSentryContext(
          (value as Record<string, unknown>)[key],
          seen,
          depth + 1
        );
      } catch {
        cleaned[key] = '[UNSERIALIZABLE]';
      }
    }
    return cleaned;
  }

  return String(value);
}

export function isFrontendSentryEnabled(): boolean {
  return Boolean(resolveRuntimeDsn());
}

export function buildFrontendSentryEvent(
  error: unknown,
  context?: Record<string, unknown>,
  locationHref?: string
): Record<string, unknown> {
  const errorObj = error instanceof Error ? error : new Error(String(error));
  const safeMessage = scrubText(errorObj.message || 'Unknown frontend error');
  const safeStack = scrubText(errorObj.stack || '');
  const resolvedHref =
    locationHref ?? (typeof window !== 'undefined' ? window.location?.href || '' : '');
  const safeUrl = sanitizeFrontendSentryUrl(resolvedHref);

  let safeExtra: unknown;
  if (context !== undefined) {
    try {
      safeExtra = sanitizeSentryContext(context);
    } catch {
      safeExtra = { sanitizationError: true };
    }
  }

  return {
    event_id: Math.random().toString(36).substring(2) + Date.now().toString(36),
    timestamp: new Date().toISOString(),
    platform: 'javascript',
    level: 'error',
    logger: 'aiims-frontend',
    environment:
      (import.meta as unknown as { env?: Record<string, string> }).env?.MODE || 'production',
    exception: {
      values: [
        {
          type: errorObj.name || 'Error',
          value: safeMessage,
          stacktrace: {
            frames: safeStack.split('\n').map((line) => ({ filename: line.trim() })),
          },
        },
      ],
    },
    request: safeUrl ? { url: safeUrl } : undefined,
    extra: safeExtra,
  };
}

export async function captureFrontendError(
  error: unknown,
  context?: Record<string, unknown>,
  options?: { dsn?: string }
): Promise<void> {
  const activeDsn = resolveRuntimeDsn(options?.dsn);
  if (!activeDsn) {
    return;
  }

  try {
    const event = buildFrontendSentryEvent(error, context);

    await fetch(activeDsn.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Sentry-Auth': `Sentry sentry_version=7, sentry_client=aiims-frontend/1.0.0, sentry_key=${activeDsn.publicKey}`,
      },
      body: JSON.stringify(event),
    }).catch(() => {});
  } catch {
    // Sentry capture failure must never disrupt UI
  }
}

/**
 * Initializes global error listeners if Sentry is configured.
 */
export function initFrontendSentry(): void {
  if (!isEnabled) {
    return;
  }

  window.addEventListener('error', (event) => {
    captureFrontendError(event.error || event.message);
  });

  window.addEventListener('unhandledrejection', (event) => {
    captureFrontendError(event.reason);
  });
}
