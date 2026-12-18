import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPendingSummaryStore } from '../pendingSummaryStore';

const summary = (totalPending: number) => ({ success: true, totalPending });

describe('pending summary store', () => {
  let page: EventTarget & { visibilityState: string };

  beforeEach(() => {
    vi.useFakeTimers();
    page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    vi.stubGlobal('document', page);
    vi.stubGlobal('window', new EventTarget());
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const setVisibility = (value: string) => {
    page.visibilityState = value;
    page.dispatchEvent(new Event('visibilitychange'));
  };

  it('shares one read per minute between everything that shows it', async () => {
    const read = vi.fn().mockResolvedValue(summary(4));
    const store = createPendingSummaryStore(read);
    const stops = [store.subscribe(() => {}), store.subscribe(() => {})];
    await vi.advanceTimersByTimeAsync(59_000);
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(read).toHaveBeenCalledTimes(2);
    stops.forEach((stop) => stop());
    await vi.advanceTimersByTimeAsync(600_000);
    expect(read).toHaveBeenCalledTimes(2);
    expect(store.getState().summary).toBeNull();
  });

  it('does not poll in a hidden tab and catches up when it is shown again', async () => {
    const read = vi.fn().mockResolvedValue(summary(1));
    const store = createPendingSummaryStore(read);
    const stop = store.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(0);
    setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(600_000);
    expect(read).toHaveBeenCalledTimes(1);
    setVisibility('visible');
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledTimes(2);
    stop();
  });

  it('keeps the last counts after a failure and waits for Retry-After', async () => {
    const read = vi
      .fn()
      .mockResolvedValueOnce(summary(7))
      .mockResolvedValue({ success: false, status: 429, retryAfterSeconds: 300 });
    const store = createPendingSummaryStore(read);
    const stop = store.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(60_000);
    expect(store.getState().summary?.totalPending).toBe(7);
    expect(store.getState().error).toContain('about 5 minutes');
    await vi.advanceTimersByTimeAsync(299_000);
    expect(read).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(read).toHaveBeenCalledTimes(3);
    stop();
  });

  it('never reports a count when the first read fails', async () => {
    const store = createPendingSummaryStore(vi.fn().mockRejectedValue(new Error('offline')));
    const stop = store.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getState()).toMatchObject({ summary: null, loading: false });
    expect(store.getState().error).toContain('could not be loaded');
    stop();
  });
});
