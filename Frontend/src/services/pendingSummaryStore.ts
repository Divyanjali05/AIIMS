import { useSyncExternalStore } from 'react';
import { apiClient } from '../api/client';
import { PendingSummaryResponse } from '../types';
import { getLoadErrorMessage, getPendingPollDelay } from '../utils/evaluatorRoutes';

export interface PendingSummaryState {
  /** Last summary that loaded, kept when a later read fails. Null until one has loaded. */
  summary: PendingSummaryResponse | null;
  error: string | null;
  loading: boolean;
}

const EMPTY_STATE: PendingSummaryState = { summary: null, error: null, loading: false };

/**
 * One pending-review summary for the bell, the sidebar and the dashboard. It polls only while
 * something shows it and the browser tab is visible, and slows down while reads fail.
 */
export const createPendingSummaryStore = (read: () => Promise<any>) => {
  let state = EMPTY_STATE;
  let latestRead = 0;
  let failures = 0;
  let nextReadAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();

  const update = (patch: Partial<PendingSummaryState>) => {
    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
  };

  const schedule = () => {
    clearTimeout(timer);
    if (listeners.size === 0 || document.visibilityState === 'hidden') return;
    timer = setTimeout(refresh, Math.max(0, nextReadAt - Date.now()));
  };

  async function refresh(): Promise<void> {
    latestRead += 1;
    const readId = latestRead;
    clearTimeout(timer);
    update({ loading: true });
    let res: any = null;
    try {
      res = await read();
    } catch {
      // Handled below like any other failed read
    }
    if (readId !== latestRead) return;
    if (res?.success) {
      failures = 0;
      update({ summary: res, error: null, loading: false });
    } else {
      failures += 1;
      update({ error: getLoadErrorMessage(res, 'Pending reviews'), loading: false });
    }
    nextReadAt = Date.now() + getPendingPollDelay(failures, res?.retryAfterSeconds);
    schedule();
  }

  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    if (listeners.size === 1) {
      document.addEventListener('visibilitychange', schedule);
      window.addEventListener('aiims:evaluator-pending-updated', refresh);
      void refresh();
    }
    return () => {
      listeners.delete(listener);
      if (listeners.size > 0) return;
      // Nothing shows the summary any more, so the next account must not see this one's
      document.removeEventListener('visibilitychange', schedule);
      window.removeEventListener('aiims:evaluator-pending-updated', refresh);
      clearTimeout(timer);
      latestRead += 1;
      failures = 0;
      state = EMPTY_STATE;
    };
  };

  return { subscribe, refresh, getState: () => state };
};

const store = createPendingSummaryStore(() => apiClient.getPendingSummary());

export const usePendingSummary = (): PendingSummaryState & { refresh: () => Promise<void> } => ({
  ...useSyncExternalStore(store.subscribe, store.getState),
  refresh: store.refresh,
});
