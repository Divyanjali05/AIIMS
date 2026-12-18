/**
 * urlSecurity.ts
 * ============================================================================
 * Strict URL and scheme validation utilities for frontend links, images,
 * attachments, and external navigation actions.
 * ============================================================================
 */

const CONTROL_CHARS_REGEX = /[\u0000-\u001F\u007F]/;
const RASTER_IMAGE_DATA_URI_REGEX =
  /^data:image\/(?:png|jpeg|jpg|webp|gif|avif);base64,[A-Za-z0-9+/=]+$/i;
const DEFAULT_ALLOWED_INTERNAL_PREFIXES = ['/api/clarity/materials/', '/api/focus/attachments/'];

/**
 * Validates ordinary external web URLs, permitting only http: and https:
 * with a non-empty hostname and no embedded credentials or control chars.
 */
export function sanitizeHttpUrl(rawUrl?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || CONTROL_CHARS_REGEX.test(trimmed)) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return null;
    }
    if (!parsed.hostname || parsed.username || parsed.password) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Validates external navigation targets (`<a href>` and `window.open`).
 * Strictly allows http: and https: URLs only.
 */
export function sanitizeExternalNavigationUrl(rawUrl?: string | null): string | null {
  return sanitizeHttpUrl(rawUrl);
}

/**
 * Validates URLs that may reference either a safe external http(s) resource
 * or an authenticated internal AIIMS material/attachment download endpoint.
 */
export function sanitizeInternalOrHttpUrl(
  rawUrl?: string | null,
  allowedInternalPrefixes: readonly string[] = DEFAULT_ALLOWED_INTERNAL_PREFIXES
): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || CONTROL_CHARS_REGEX.test(trimmed)) {
    return null;
  }

  // Allow explicitly whitelisted relative API paths without traversal or protocol-relative prefixes
  if (
    trimmed.startsWith('/') &&
    !trimmed.startsWith('//') &&
    !trimmed.includes('\\') &&
    !trimmed.includes('..') &&
    !/\s/.test(trimmed) &&
    allowedInternalPrefixes.some((prefix) => trimmed.startsWith(prefix))
  ) {
    return trimmed;
  }

  return sanitizeHttpUrl(trimmed);
}

/**
 * Validates image `src` values, permitting safe http(s) URLs, whitelisted
 * internal endpoints, and base64 raster images (png/jpeg/webp/gif/avif).
 * Explicitly blocks `javascript:`, `data:image/svg+xml`, `data:text/html`, and `blob:`.
 */
export function sanitizeImageSrc(rawUrl?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || CONTROL_CHARS_REGEX.test(trimmed)) {
    return null;
  }

  if (RASTER_IMAGE_DATA_URI_REGEX.test(trimmed)) {
    return trimmed;
  }

  return sanitizeInternalOrHttpUrl(trimmed);
}

export interface ApiBaseUrlValidationOptions {
  isNative: boolean;
  isDev: boolean;
  currentOrigin?: string | null;
  allowedWebOrigins?: readonly string[];
  allowedNativeOrigins?: readonly string[];
}

function isPrivateOrLocalDevHostname(rawHostname: string): boolean {
  const host = rawHostname.trim().toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1' || host === '10.0.2.2') {
    return true;
  }
  const octets = host.split('.');
  if (octets.length !== 4) return false;
  if (!octets.every((o) => /^(?:0|[1-9]\d{0,2})$/.test(o) && Number(o) <= 255)) {
    return false;
  }
  const [a, b] = octets.map(Number);
  if (a === 10 || a === 127) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

/**
 * Strictly validates an API Base URL override or build-time URL.
 * - Rejects control chars, whitespace, backslashes, protocol-relative URLs, query strings, fragments, and embedded credentials.
 * - On Web (`!isNative`): permits relative `/...` paths or exact-origin matches against `currentOrigin` / `allowedWebOrigins`.
 * - On Native (`isNative`): requires explicitly configured `https:` origins in production; allows `http:` ONLY for local/emulator/RFC-1918 targets when `isDev === true`.
 */
export function validateApiBaseUrl(
  rawUrl: string | null | undefined,
  options: ApiBaseUrlValidationOptions
): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (
    !trimmed ||
    CONTROL_CHARS_REGEX.test(trimmed) ||
    /\s/.test(trimmed) ||
    trimmed.includes('\\') ||
    trimmed.startsWith('//') ||
    trimmed.includes('?') ||
    trimmed.includes('#')
  ) {
    return null;
  }

  // Relative same-origin paths (Web only)
  if (trimmed.startsWith('/')) {
    if (options.isNative || trimmed.includes('..')) {
      return null;
    }
    const cleanRelative = trimmed.replace(/\/+$/, '') || '/';
    return cleanRelative;
  }

  try {
    const parsed = new URL(trimmed);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return null;
    }
    if (
      !parsed.hostname ||
      parsed.hostname.includes('*') ||
      parsed.hostname.toLowerCase().includes('%2a') ||
      parsed.username ||
      parsed.password ||
      parsed.search ||
      parsed.hash
    ) {
      return null;
    }

    // Reject octal, hex, or integer IP obfuscation (e.g. http://0177.0.0.1) normalized silently by WHATWG URL
    const rawAuthorityMatch = trimmed.match(/^https?:\/\/([^/?#]+)/i);
    const rawHostPort = rawAuthorityMatch ? rawAuthorityMatch[1] : '';
    const rawHost = rawHostPort.startsWith('[') ? rawHostPort : rawHostPort.split(':')[0];
    if (
      rawHost &&
      rawHost.toLowerCase() !== parsed.hostname.toLowerCase() &&
      (isPrivateOrLocalDevHostname(parsed.hostname) || /^(?:\d|0x)/i.test(rawHost))
    ) {
      return null;
    }

    const normalizedUrl = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');

    if (options.isNative) {
      const rawNativeOrigins = options.allowedNativeOrigins || [];
      const allowedNativeOrigins = new Set<string>(
        rawNativeOrigins
          .map((o) => {
            const entry = o.trim();
            if (
              !entry ||
              entry.includes('*') ||
              entry.includes('?') ||
              entry.includes('#') ||
              /\s/.test(entry) ||
              entry.includes('\\')
            ) {
              return '';
            }
            try {
              const u = new URL(entry);
              return u.protocol === 'https:' &&
                u.hostname &&
                !u.hostname.includes('*') &&
                !u.hostname.toLowerCase().includes('%2a') &&
                !u.username &&
                !u.password
                ? u.origin
                : '';
            } catch {
              return '';
            }
          })
          .filter(Boolean)
      );

      if (parsed.protocol === 'https:') {
        if (allowedNativeOrigins.has(parsed.origin)) {
          return normalizedUrl;
        }
        // In explicit dev mode only, permit local/emulator/RFC-1918 HTTPS endpoints
        if (options.isDev && isPrivateOrLocalDevHostname(parsed.hostname)) {
          return normalizedUrl;
        }
        return null;
      }
      // http: on mobile is permitted ONLY in explicit dev mode for emulator/loopback/RFC-1918 hosts
      if (options.isDev && isPrivateOrLocalDevHostname(parsed.hostname)) {
        return normalizedUrl;
      }
      return null;
    }

    // Web: enforce exact origin equality against current browser origin or explicit allowlist
    const allowedOrigins = new Set<string>(
      (options.allowedWebOrigins || [])
        .map((o) => {
          try {
            return new URL(o.trim()).origin;
          } catch {
            return '';
          }
        })
        .filter(Boolean)
    );
    if (options.currentOrigin) {
      try {
        allowedOrigins.add(new URL(options.currentOrigin).origin);
      } catch {
        // Ignore non-HTTP browser origin (e.g., invalid test stub)
      }
    }

    if (!allowedOrigins.has(parsed.origin)) {
      return null;
    }

    return normalizedUrl;
  } catch {
    return null;
  }
}
