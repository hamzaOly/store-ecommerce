import { useCallback, useState, type ReactNode } from 'react';
import { StaffApiError } from './api';
import { StepUp } from './StepUp';

export function useGuarded(onError: (message: string) => void): {
  run: (action: () => Promise<unknown>) => Promise<void>;
  prompt: ReactNode;
} {
  const [pending, setPending] = useState<(() => Promise<unknown>) | null>(null);

  const run = useCallback(
    async (action: () => Promise<unknown>) => {
      try {
        await action();
      } catch (error) {
        if (
          error instanceof StaffApiError &&
          error.code === 'step_up_required'
        ) {
          setPending(() => action);
          return;
        }
        onError(messageFor(error));
      }
    },
    [onError],
  );

  const prompt =
    pending === null ? null : (
      <StepUp
        onCancel={() => setPending(null)}
        onDone={() => {
          const action = pending;
          setPending(null);
          void run(action);
        }}
      />
    );
  return { run, prompt };
}

export function messageFor(error: unknown): string {
  if (!(error instanceof StaffApiError)) {
    return 'The request failed.';
  }
  if (error.status === 403) {
    return 'You do not have permission for this action.';
  }
  if (error.status === 429) {
    return 'Too many requests. Wait and try again.';
  }
  if (error.status === 409) {
    return `Not saved: ${(error.reason ?? 'conflict').replaceAll('_', ' ')}. Reload and try again.`;
  }
  if (error.status === 400) {
    return 'Some values are not valid.';
  }
  return 'The request failed.';
}
