import { useCallback, useEffect, useRef, useState } from 'react';
import { getLoadErrorMessage } from '../utils/evaluatorRoutes';

export interface StaffRead<T> {
  /** Result for the current parameters, or null until it has loaded. */
  data: T | null;
  /** Why the last read failed. With `data` set, the data shown is from an earlier read. */
  error: string | null;
  loading: boolean;
  reload: () => Promise<void>;
}

interface StaffReadOptions<P, T> {
  params: P;
  /** Reads only while true, e.g. while the tab that shows the result is open. */
  enabled: boolean;
  /** Names the content in error messages, e.g. "The student list". */
  subject: string;
  read: (params: P) => Promise<any>;
  select: (res: any) => T;
  onError?: (message: string) => void;
}

/**
 * Loads a staff view. A failed read is reported as an error and never as an empty result, and an
 * answer to earlier parameters is ignored.
 */
export function useStaffRead<P, T>(options: StaffReadOptions<P, T>): StaffRead<T> {
  const key = JSON.stringify(options.params);
  const { enabled } = options;
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const latestRead = useRef(0);
  const [result, setResult] = useState<{ key: string; data: T } | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    const { params, read, select, subject, onError } = optionsRef.current;
    latestRead.current += 1;
    const readId = latestRead.current;
    setLoading(true);
    let res: any = null;
    try {
      res = await read(params);
    } catch {
      // Handled below like any other failed read
    }
    if (readId !== latestRead.current) return;
    setLoading(false);
    if (res?.success) {
      setResult({ key, data: select(res) });
      setFailure(null);
    } else {
      const message = getLoadErrorMessage(res, subject);
      setFailure({ key, message });
      onError?.(message);
    }
  }, [key]);

  useEffect(() => {
    if (enabled) void reload();
  }, [enabled, reload]);

  useEffect(
    () => () => {
      latestRead.current += 1;
    },
    []
  );

  return {
    data: result?.key === key ? result.data : null,
    error: failure?.key === key ? failure.message : null,
    loading,
    reload,
  };
}
