export interface WordRange {
  min: number;
  max: number;
}

/** Reads a stated length such as "600 to 1,000 words" or "600-1000 words" from an assignment. */
export const parseWordRange = (...texts: Array<string | null | undefined>): WordRange | null => {
  for (const text of texts) {
    const match = (text || '').match(/(\d[\d,]*)\s*(?:to|-|–|—)\s*(\d[\d,]*)\s*words/i);
    if (!match) continue;
    const min = Number(match[1].replace(/,/g, ''));
    const max = Number(match[2].replace(/,/g, ''));
    if (min > 0 && max >= min) return { min, max };
  }
  return null;
};

export const countWords = (text: string): number => {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
};
