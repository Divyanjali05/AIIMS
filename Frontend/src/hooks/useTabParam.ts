import { useCallback, useEffect, useState } from 'react';
import { pushViewParams, readViewParams } from '../utils/viewParams';

/**
 * Keeps the selected sub-tab in the URL as `?tab=`, so refresh, Back/Forward and shared links
 * open the same tab. The first tab is the default and leaves the URL clean.
 */
export function useTabParam<T extends string>(tabs: readonly T[]): [T, (tab: T) => void] {
  const readTab = useCallback((): T => {
    const requested = readViewParams().tab as T;
    return tabs.includes(requested) ? requested : tabs[0];
  }, [tabs]);
  const [tab, setTab] = useState<T>(readTab);

  useEffect(() => {
    const syncFromUrl = () => setTab(readTab());
    window.addEventListener('popstate', syncFromUrl);
    return () => window.removeEventListener('popstate', syncFromUrl);
  }, [readTab]);

  const selectTab = useCallback(
    (next: T) => {
      pushViewParams({ ...readViewParams(), tab: next === tabs[0] ? null : next });
      setTab(next);
    },
    [tabs]
  );

  return [tab, selectTab];
}
