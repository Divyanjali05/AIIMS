/**
 * Shared helpers for validating list-endpoint query parameters.
 */

export interface PaginationResult {
  page: number;
  limit: number;
  skip: number;
  error?: string;
}

const parseBoundedInteger = (raw: unknown, fallback: number, max: number): number | null => {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const text = String(raw).trim();
  if (!/^\d+$/.test(text)) return null;
  const value = Number(text);
  return value >= 1 && value <= max ? value : null;
};

// Keeps (page - 1) * limit inside the 32-bit offset range PostgreSQL/Prisma accept
const MAX_PAGE = 1_000_000;

/**
 * Strictly parses `page` and `limit`. Missing values use defaults; anything that is not a
 * positive whole number in range yields an `error` suitable for an HTTP 400 response.
 */
export function parsePagination(
  query: { page?: unknown; limit?: unknown },
  options: { defaultLimit?: number; maxLimit?: number; allowAll?: boolean } = {}
): PaginationResult {
  const { defaultLimit = 25, maxLimit = 100, allowAll = false } = options;

  const page = parseBoundedInteger(query.page, 1, MAX_PAGE);
  if (page === null) {
    return { page: 1, limit: defaultLimit, skip: 0, error: 'page must be a positive integer.' };
  }

  const wantsAll =
    allowAll &&
    String(query.limit ?? '')
      .trim()
      .toLowerCase() === 'all';
  const limit = wantsAll ? maxLimit : parseBoundedInteger(query.limit, defaultLimit, maxLimit);
  if (limit === null) {
    return {
      page,
      limit: defaultLimit,
      skip: 0,
      error: `limit must be a positive integer no greater than ${maxLimit}.`,
    };
  }

  return { page, limit, skip: (page - 1) * limit };
}

/**
 * Checks optional filter values against the ones a list supports (case-insensitive). Missing and
 * empty values pass. Returns a user-facing error, or null when every value is supported.
 */
export function validateFilterValues(
  query: Record<string, unknown>,
  allowed: Record<string, readonly string[]>
): string | null {
  for (const [name, values] of Object.entries(allowed)) {
    const raw = query[name];
    if (raw === undefined || raw === null || raw === '') continue;
    if (typeof raw !== 'string' || !values.includes(raw.trim().toLowerCase())) {
      return `${name} must be one of: ${values.join(', ')}.`;
    }
  }
  return null;
}

/**
 * Escapes LIKE wildcards so `%`, `_` and `\` in a search box match literally.
 * Prisma's `contains` filter passes them straight to PostgreSQL's ILIKE.
 */
export function escapeLikePattern(term: string): string {
  return term.replace(/[\\%_]/g, '\\$&');
}

/** Longest search term a list accepts; the search boxes use the same limit. */
export const MAX_SEARCH_LENGTH = 100;

/** Trims a search term and cuts it to the supported length. Non-text values count as no search. */
export function normalizeSearchTerm(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return Array.from(raw.trim()).slice(0, MAX_SEARCH_LENGTH).join('').trim();
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}/;

/** Validates an optional from/to date pair. Returns a user-facing error, or null when valid. */
export function validateDateRange(from: unknown, to: unknown): string | null {
  const parse = (value: unknown): Date | null | undefined => {
    if (value === undefined || value === null || String(value).trim() === '') return undefined;
    const text = String(value).trim();
    const date = new Date(text);
    return ISO_DATE.test(text) && !Number.isNaN(date.getTime()) ? date : null;
  };
  const fromDate = parse(from);
  const toDate = parse(to);
  if (fromDate === null) return 'From date is not a valid date.';
  if (toDate === null) return 'To date is not a valid date.';
  if (fromDate && toDate && fromDate.getTime() > toDate.getTime()) {
    return 'From date cannot be later than the To date.';
  }
  return null;
}
