/** Helpers for showing Clarity course materials in the reader. */

export interface MaterialSlide {
  title: string;
  body: string;
}

const SLIDE_HEADING = /^[ \t]*slide[ \t]+(\d+)[ \t]*[-–—:.]?[ \t]*(.*)$/gim;

/**
 * Splits slide notes written as "SLIDE 1 - Title" blocks into separate slides.
 * Returns an empty list when the text has fewer than two such headings, so it is shown as one page.
 */
export function splitSlides(text?: string | null): MaterialSlide[] {
  const body = text || '';
  const headings = [...body.matchAll(SLIDE_HEADING)];
  if (headings.length < 2) return [];
  return headings.map((match, i) => {
    const start = (match.index ?? 0) + match[0].length;
    const end = i + 1 < headings.length ? (headings[i + 1].index ?? body.length) : body.length;
    return {
      title: match[2].trim() || `Slide ${match[1]}`,
      body: body.slice(start, end).trim(),
    };
  });
}

/** The video id of a YouTube watch, short or embed link, so it can play inside the page. */
export function getYouTubeId(url?: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\.|^m\./, '');
    let id: string | null = null;
    if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
    else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      id =
        u.searchParams.get('v') ||
        u.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)/)?.[1] ||
        null;
    }
    return id && /^[\w-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

/**
 * Reads CSV text into rows of cells. Handles quoted cells, commas and line breaks
 * inside quotes, and "" as an escaped quote. Blank lines are skipped.
 */
export function parseCsvRows(text: string, maxRows = Infinity): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const endRow = () => {
    row.push(cell);
    if (row.some((c) => c.trim() !== '')) rows.push(row);
    row = [];
    cell = '';
  };
  for (let i = 0; i < text.length && rows.length < maxRows; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"' && cell === '') {
      quoted = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      endRow();
    } else {
      cell += ch;
    }
  }
  if (rows.length < maxRows && (cell !== '' || row.length > 0)) endRow();
  return rows;
}

export type MaterialBlock = { text: string } | { rows: string[][] };

/** Where each column after the first starts, for a line laid out with two or more spaces. */
const columnStarts = (line: string): number[] =>
  [...line.matchAll(/\S {2,}(?=\S)/g)].map((gap) => (gap.index ?? 0) + gap[0].length);

/** Cuts a line at the given columns, or returns null when it does not follow them. */
const cutAtColumns = (line: string, starts: number[]): string[] | null => {
  const follows = starts.every(
    (at) => line[at - 1] === ' ' && line[at] !== undefined && line[at] !== ' '
  );
  if (!follows) return null;
  const cells = [0, ...starts].map((at, i) => line.slice(at, starts[i]).trim());
  return cells.every(Boolean) ? cells : null;
};

/**
 * Finds columns that were lined up with spaces, which only align in a fixed-width font, so the
 * reader can show them as a table. Everything else is returned unchanged as text.
 */
export function splitColumnBlocks(text?: string | null): MaterialBlock[] {
  const lines = (text || '').split(/\r?\n/);
  const blocks: MaterialBlock[] = [];
  let plain: string[] = [];
  const flushPlain = () => {
    if (plain.length > 0) blocks.push({ text: plain.join('\n') });
    plain = [];
  };
  let inCode = false;
  let i = 0;
  while (i < lines.length) {
    if (lines[i].trim().startsWith('```')) inCode = !inCode;
    const starts = inCode ? [] : columnStarts(lines[i]);
    const rows: string[][] = [];
    if (starts.length > 0) {
      for (let j = i; j < lines.length; j += 1) {
        const cells = cutAtColumns(lines[j], starts);
        if (!cells) break;
        rows.push(cells);
      }
    }
    if (rows.length >= 2) {
      flushPlain();
      blocks.push({ rows });
      i += rows.length;
    } else {
      plain.push(lines[i]);
      i += 1;
    }
  }
  flushPlain();
  return blocks;
}
