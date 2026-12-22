/** Station and capability colours fill bars and borders; as small text they need a shade that
 * reaches 4.5:1 on the page in each theme. */
const READABLE_TEXT: Record<string, { light: string; dark: string }> = {
  '#4f46e5': { light: '#4338ca', dark: '#a5b4fc' },
  '#6366f1': { light: '#4338ca', dark: '#a5b4fc' },
  '#0284c7': { light: '#0369a1', dark: '#7dd3fc' },
  '#7c3aed': { light: '#6d28d9', dark: '#c4b5fd' },
  '#b45309': { light: '#92400e', dark: '#fcd34d' },
  '#d97706': { light: '#92400e', dark: '#fcd34d' },
  '#059669': { light: '#047857', dark: '#6ee7b7' },
};
export const readableText = (color: string, isDark: boolean): string =>
  READABLE_TEXT[color.toLowerCase()]?.[isDark ? 'dark' : 'light'] ?? color;
