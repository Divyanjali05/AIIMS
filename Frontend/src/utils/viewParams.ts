/**
 * Keeps the state of a multi-step screen (Clarity, Focus) in the URL query string, so that
 * refresh, browser Back/Forward and shared links restore the same view.
 */
export type ViewParams = Record<string, string>;

export const readViewParams = (search: string = window.location.search): ViewParams => {
  const result: ViewParams = {};
  new URLSearchParams(search || '').forEach((value, key) => {
    result[key] = value;
  });
  return result;
};

export const buildViewSearch = (params: Record<string, string | null | undefined>): string => {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value) query.set(key, value);
  });
  const text = query.toString();
  return text ? `?${text}` : '';
};

/** Adds a history entry for the given view. Does nothing when the URL already matches. */
export const pushViewParams = (
  params: Record<string, string | null | undefined>,
  options: { replace?: boolean } = {}
): void => {
  const target = `${window.location.pathname}${buildViewSearch(params)}`;
  if (`${window.location.pathname}${window.location.search}` === target) return;
  if (options.replace) window.history.replaceState(null, '', target);
  else window.history.pushState(null, '', target);
};
