export interface PaletteEntry {
  title: string;
  desc: string;
  category: string;
}

/** Lower is better. Title matches always come before description and category matches. */
const rank = (item: PaletteEntry, q: string): number => {
  const title = item.title.toLowerCase();
  if (title === q) return 0;
  if (title.startsWith(q)) return 1;
  if (title.split(/\s+/).some((word) => word.startsWith(q))) return 2;
  if (title.includes(q)) return 3;
  if (item.category.toLowerCase().includes(q)) return 4;
  if (item.desc.toLowerCase().includes(q)) return 5;
  return -1;
};

export const rankPaletteItems = <T extends PaletteEntry>(items: T[], query: string): T[] => {
  const q = query.toLowerCase().trim();
  if (!q) return items;
  return items
    .map((item, index) => ({ item, index, score: rank(item, q) }))
    .filter((entry) => entry.score >= 0)
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map((entry) => entry.item);
};
