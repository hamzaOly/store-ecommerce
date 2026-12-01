import { useLocale } from './i18n/locale';
import { CartPage } from './pages/CartPage';
import { CatalogPage } from './pages/CatalogPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { ProductPage } from './pages/ProductPage';
import { SignInPage } from './pages/SignInPage';
import { Link, useRouter } from './router';
import { useStore } from './store';

export function App() {
  const { locale, setLocale, t } = useLocale();
  const { route } = useRouter();
  const { cart, session, signOut } = useStore();
  return (
    <div className="min-h-dvh bg-surface text-ink">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-4 focus:rounded focus:bg-ink focus:px-3 focus:py-2 focus:text-surface"
      >
        {t('app.skip')}
      </a>
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <Link to="/" className="text-lg font-semibold">
            {t('app.name')}
          </Link>
          <nav
            aria-label={t('app.name')}
            className="flex items-center gap-1 text-sm"
          >
            <Link
              to="/cart"
              className="flex min-h-11 items-center rounded px-3 hover:bg-muted focus-visible:outline-2 focus-visible:outline-accent"
            >
              {t('cart.link', { count: cart?.itemCount ?? 0 })}
            </Link>
            {session.status === 'signedIn' ? (
              <button
                type="button"
                onClick={() => void signOut()}
                className="min-h-11 rounded px-3 hover:bg-muted focus-visible:outline-2 focus-visible:outline-accent"
              >
                {t('account.signOut')}
              </button>
            ) : (
              <Link
                to="/sign-in?next=%2Fcart"
                className="flex min-h-11 items-center rounded px-3 hover:bg-muted focus-visible:outline-2 focus-visible:outline-accent"
              >
                {t('account.signIn')}
              </Link>
            )}
            <button
              type="button"
              lang={locale === 'ar' ? 'en' : 'ar'}
              aria-label={t('nav.languageLabel')}
              onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')}
              className="min-h-11 min-w-11 rounded border border-line px-3 text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {t('nav.language')}
            </button>
          </nav>
        </div>
        <p role="note" className="bg-muted px-4 py-2 text-center text-sm">
          {t('home.notice')}
        </p>
      </header>
      <main id="main" className="mx-auto max-w-6xl px-4 py-6">
        {route.name === 'list' && <CatalogPage query={route.query} />}
        {route.name === 'product' && (
          <ProductPage key={route.slug} slug={route.slug} />
        )}
        {route.name === 'cart' && <CartPage />}
        {route.name === 'signIn' && (
          <SignInPage key="signIn" mode="signIn" next={route.next} />
        )}
        {route.name === 'verifyPhone' && (
          <SignInPage key="verify" mode="verify" next={route.next} />
        )}
        {route.name === 'checkout' && <CheckoutPage />}
        {route.name === 'notFound' && <NotFoundPage />}
      </main>
    </div>
  );
}
