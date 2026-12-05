import { useCallback, useEffect, useRef, useState } from 'react';
import { StaffApiError } from './api';

export type Loaded<T> =
  | { status: 'loading' }
  | { status: 'error'; code: number }
  | { status: 'ready'; data: T };

export function useStaffLoad<T>(
  load: (signal: AbortSignal) => Promise<T>,
  key: string,
): { state: Loaded<T>; reload: () => void } {
  const loader = useRef(load);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    state: Loaded<T>;
  } | null>(null);
  const token = `${key}#${attempt}`;

  useEffect(() => {
    loader.current = load;
  });

  useEffect(() => {
    const controller = new AbortController();
    loader.current(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) {
          setResult({ key, state: { status: 'ready', data } });
        }
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          const code = error instanceof StaffApiError ? error.status : 0;
          setResult({ key, state: { status: 'error', code } });
        }
      },
    );
    return () => controller.abort();
  }, [token, key]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return {
    state: result?.key === key ? result.state : { status: 'loading' },
    reload,
  };
}
