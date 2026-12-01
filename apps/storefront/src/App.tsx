import { useLocale } from './i18n/locale';

export function App() {
  const { locale, setLocale, t } = useLocale();
  return (
    <div className="min-h-dvh bg-surface text-ink">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-4 focus:rounded focus:bg-ink focus:px-3 focus:py-2 focus:text-surface"
      >
        {t('app.skip')}
      </a>
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3">
          <p className="text-lg font-semibold">{t('app.name')}</p>
          <button
            type="button"
            lang={locale === 'ar' ? 'en' : 'ar'}
            aria-label={t('nav.languageLabel')}
            onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')}
            className="min-h-11 min-w-11 rounded border border-line px-3 text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {t('nav.language')}
          </button>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-5xl px-4 py-8">
        <h1 className="text-2xl font-semibold">{t('home.greeting')}</h1>
        <p className="mt-3 text-subtle">{t('home.market')}</p>
        <p
          role="note"
          className="mt-6 rounded border border-line bg-muted px-4 py-3 text-sm"
        >
          {t('home.notice')}
        </p>
      </main>
    </div>
  );
}
