import { useCallback, useState, type ReactNode } from 'react';
import { StaffApiError } from './api';
import { useStaffLocale } from './i18n/locale';
import { STAFF_MESSAGES, type StaffKey } from './i18n/messages';
import { StepUp } from './StepUp';

export function useGuarded(
  onError: (message: string) => void,
  onCancel?: () => void,
): {
  run: (action: () => Promise<unknown>, vars?: Vars) => Promise<void>;
  prompt: ReactNode;
} {
  const { t } = useStaffLocale();
  const [pending, setPending] = useState<{
    action: () => Promise<unknown>;
    vars?: Vars;
  } | null>(null);

  const run = useCallback(
    async (action: () => Promise<unknown>, vars?: Vars) => {
      try {
        await action();
      } catch (error) {
        if (
          error instanceof StaffApiError &&
          error.code === 'step_up_required'
        ) {
          setPending({ action, vars });
          return;
        }
        onError(messageFor(error, t, vars));
      }
    },
    [onError, t],
  );

  const prompt =
    pending === null ? null : (
      <StepUp
        onCancel={() => {
          setPending(null);
          onCancel?.();
        }}
        onDone={() => {
          const { action, vars } = pending;
          setPending(null);
          void run(action, vars);
        }}
      />
    );
  return { run, prompt };
}

type Vars = Record<string, string | number>;
type Translate = (key: StaffKey, vars?: Vars) => string;

export function messageFor(
  error: unknown,
  t: Translate,
  vars: Vars = {},
): string {
  if (!(error instanceof StaffApiError)) {
    return t('err.network');
  }
  const { status, code, reason } = error;
  if (status === 401) {
    return t('err.signedOut');
  }
  if (status === 403) {
    return t('err.forbidden');
  }
  if (status === 404) {
    return t('err.notFound');
  }
  if (status === 429) {
    return t('err.tooMany');
  }
  if (status === 503 && code === 'images_unavailable') {
    return t('err.imagesUnavailable');
  }
  if (status === 400) {
    return t(code === 'invalid_image' ? 'err.invalidImage' : 'err.invalid');
  }
  if (status === 409 && code === 'login_name_taken') {
    return t('err.loginTaken');
  }
  if (status === 409) {
    const key = `conflict.${reason ?? ''}`;
    if (key === 'conflict.sku_taken' && 'sku' in vars) {
      return t('conflict.sku_taken.named', vars);
    }
    if (isKey(key)) {
      return t(key, vars);
    }
  }
  return t('err.unknown', { status });
}

function isKey(key: string): key is StaffKey {
  return Object.hasOwn(STAFF_MESSAGES.en, key);
}
