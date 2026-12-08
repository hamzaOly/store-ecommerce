import { useCallback, useState, type ReactNode } from 'react';
import { StaffApiError } from './api';
import { useStaffLocale } from './i18n/locale';
import { STAFF_MESSAGES, type StaffKey } from './i18n/messages';
import { StepUp } from './StepUp';

export function useGuarded(onError: (message: string) => void): {
  run: (action: () => Promise<unknown>) => Promise<void>;
  prompt: ReactNode;
} {
  const { t } = useStaffLocale();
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
        onError(messageFor(error, t));
      }
    },
    [onError, t],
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

type Translate = (key: StaffKey, vars?: Record<string, string>) => string;

export function messageFor(error: unknown, t: Translate): string {
  if (!(error instanceof StaffApiError)) {
    return t('err.failed');
  }
  if (error.status === 403) {
    return t('err.forbidden');
  }
  if (error.status === 503 && error.code === 'images_unavailable') {
    return t('err.imagesUnavailable');
  }
  if (error.status === 429) {
    return t('err.tooMany');
  }
  if (error.status === 409) {
    const known = `conflict.${error.reason ?? ''}`;
    if (isKey(known)) {
      return t(known);
    }
    return t('err.conflict', {
      reason: (error.reason ?? 'conflict').replaceAll('_', ' '),
    });
  }
  if (error.status === 400) {
    return t('err.invalid');
  }
  return t('err.failed');
}

function isKey(key: string): key is StaffKey {
  return Object.hasOwn(STAFF_MESSAGES.en, key);
}
