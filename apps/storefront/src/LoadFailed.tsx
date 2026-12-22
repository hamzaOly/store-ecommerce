import { useLocale } from './i18n/locale';
import { useStore } from './store';
import { ALERT, SECONDARY } from './ui';

export function LoadFailed() {
  const { t } = useLocale();
  const { refresh } = useStore();
  return (
    <div role="alert" className={`mt-6 ${ALERT}`}>
      <p>{t('store.loadFailed')}</p>
      <button
        type="button"
        onClick={() => void refresh()}
        className={`mt-2 ${SECONDARY}`}
      >
        {t('catalog.retry')}
      </button>
    </div>
  );
}
