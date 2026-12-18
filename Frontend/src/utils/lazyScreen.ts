import React from 'react';

const RELOAD_KEY = 'aiims_chunk_reload_at';
const RELOAD_COOLDOWN_MS = 60_000;

/**
 * Splits a screen into its own download. After a release, a page that is still open asks for files
 * that no longer exist, so a failed download reloads the page once to pick up the new version.
 */
export const lazyScreen = <K extends string, C extends React.ComponentType<any>>(
  load: () => Promise<Record<K, C>>,
  name: K
): React.LazyExoticComponent<C> =>
  React.lazy(async () => {
    try {
      return { default: (await load())[name] };
    } catch (error) {
      let reloadedAt = Date.now();
      try {
        reloadedAt = Number(sessionStorage.getItem(RELOAD_KEY)) || 0;
        sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
      } catch {
        // Without storage a reload could repeat forever, so the error is shown instead
      }
      if (!navigator.onLine || Date.now() - reloadedAt < RELOAD_COOLDOWN_MS) throw error;
      window.location.reload();
      return new Promise<never>(() => {});
    }
  });
