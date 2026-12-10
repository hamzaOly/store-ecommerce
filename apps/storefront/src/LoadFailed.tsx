import { useLocale } from './i18n/locale';
import { useStore } from './store';

export function LoadFailed() {
  const { t } = useLocale();
  const { refresh } = useStore();
  return (
    <div role="alert" className="mt-6 rounded border border-line bg-muted p-4">
      <p>{t('store.loadFailed')}</p>
      <button
        type="button"
        onClick={() => void refresh()}
        className="mt-2 min-h-11 rounded border border-line px-3"
      >
        {t('catalog.retry')}
      </button>
    </div>
  );
}
