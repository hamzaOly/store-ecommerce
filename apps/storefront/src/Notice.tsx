import { useLocale } from './i18n/locale';
import type { MessageKey } from './i18n/messages';

const GOOD: readonly MessageKey[] = ['cart.added', 'cart.updated'];

export function Notice({ message }: { message: MessageKey | null }) {
  const { t } = useLocale();
  const good = message !== null && GOOD.includes(message);
  return (
    <p
      aria-live="polite"
      data-testid="notice"
      className={`mt-2 flex min-h-6 items-center gap-1 text-caption ${good ? 'text-success' : 'text-coral'}`}
    >
      {message !== null && (
        <>
          <span aria-hidden="true" data-testid="notice-icon">
            {good ? '✓' : '⚠'}
          </span>
          {t(message)}
        </>
      )}
    </p>
  );
}
