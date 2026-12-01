import { useCallback, useEffect, useRef, useState } from 'react';

export type LoadState<T> =
  | { status: 'loading' }
  | { status: 'error'; code: number | null }
  | { status: 'ready'; data: T };

const LOADING = { status: 'loading' } as const;

function statusOf(error: unknown): number | null {
  return typeof error === 'object' && error !== null && 'status' in error
    ? Number((error as { status: unknown }).status)
    : null;
}

export function useLoad<T>(
  load: (signal: AbortSignal) => Promise<T>,
  key: string,
): { state: LoadState<T>; retry: () => void } {
  const loader = useRef(load);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    token: string;
    state: LoadState<T>;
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
          setResult({ token, state: { status: 'ready', data } });
        }
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setResult({
            token,
            state: { status: 'error', code: statusOf(error) },
          });
        }
      },
    );
    return () => controller.abort();
  }, [token]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { state: result?.token === token ? result.state : LOADING, retry };
}
