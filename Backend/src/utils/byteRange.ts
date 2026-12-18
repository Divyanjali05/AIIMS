/**
 * Reads an HTTP Range header ("bytes=start-end") for a file of `size` bytes.
 * Browsers send it to seek in a video or to load part of a PDF.
 *
 * Returns null when the whole file should be sent (no header, or a form this server does not
 * serve in parts, such as several ranges), and 'unsatisfiable' for a range outside the file.
 */
export function parseByteRange(
  header: string | undefined,
  size: number
): { start: number; end: number } | 'unsatisfiable' | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (match[1] === '' && match[2] === '')) return null;

  let start: number;
  let end: number;
  if (match[1] === '') {
    // "bytes=-500" is the last 500 bytes
    const suffix = Number(match[2]);
    if (suffix === 0) return 'unsatisfiable';
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] === '' ? size - 1 : Math.min(Number(match[2]), size - 1);
  }
  if (size === 0 || start >= size || start > end) return 'unsatisfiable';
  return { start, end };
}
