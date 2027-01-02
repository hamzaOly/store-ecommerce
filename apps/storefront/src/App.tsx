import { useLocale } from './i18n/locale';
import { CURRENCIES, isCurrency } from './i18n/money';
import { DemoNotice, DemoPage } from './demo/DemoPage';
import { DEMO } from './demo/flag';
import { CategoryBar } from './CategoryBar';
import { CartPage } from './pages/CartPage';
import { CatalogPage } from './pages/CatalogPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { OrderPage } from './pages/OrderPage';
import { ProductPage } from './pages/ProductPage';
import { SearchBox } from './SearchBox';
import { SignInPage } from './pages/SignInPage';
import { VerifyPhonePage } from './pages/VerifyPhonePage';
import { Link, useRouter } from './router';
import { useStore } from './store';

const ghost =
  'flex min-h-11 items-center rounded-full px-2 font-semibold sm:px-3 transition-colors duration-150 hover:bg-muted focus-visible:outline-2 focus-visible:outline-ink';

function Wordmark({ name }: { name: string }) {
  const [brand, ...rest] = name.split(' ');
  return (
    <span lang="en" dir="ltr" className="font-serif">
      <span className="text-h1 font-bold sm:text-wordmark">{brand}</span>
      {rest.length > 0 && (
        <>
          {' '}
          <span className="text-body font-semibold text-gold-700 sm:text-h2">
            {rest.join(' ')}
          </span>
        </>
      )}
    </span>
  );
}

const SERVER_ONLY = ['signIn', 'verifyPhone', 'checkout', 'order'];

export function App() {
  const { locale, setLocale, t } = useLocale();
  const { route } = useRouter();
  const { cart, session, signOut, currency, setCurrency } = useStore();
  const count = cart?.itemCount ?? 0;
  return (
    <div className="flex min-h-dvh flex-col bg-surface text-ink">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-4 focus:z-20 focus:rounded focus:bg-ink focus:px-3 focus:py-2 focus:text-surface"
      >
        {t('app.skip')}
      </a>
      <header className="sticky top-0 z-10 border-b border-line bg-surface text-ink">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-2 gap-y-2 px-4 py-3 sm:px-6 lg:px-8 lg:flex-nowrap lg:gap-x-8">
          <Link
            to="/"
            className="flex min-h-11 items-center rounded-md focus-visible:outline-2 focus-visible:outline-ink"
          >
            <Wordmark name={t('app.name')} />
          </Link>
          <div className="order-last flex w-full items-center gap-2 lg:order-none lg:w-auto lg:flex-1">
            <SearchBox className="min-w-0 flex-1" />
            <select
              aria-label={t('nav.currency')}
              value={currency}
              onChange={(e) => {
                if (isCurrency(e.target.value)) {
                  setCurrency(e.target.value);
                }
              }}
              className={`${ghost} shrink-0 cursor-pointer bg-surface text-sm`}
            >
              {CURRENCIES.map((code) => (
                <option key={code} value={code}>
                  {t(`nav.currency.${code}`)}
                </option>
              ))}
            </select>
          </div>
          <nav
            aria-label={t('app.name')}
            className="ms-auto flex items-center gap-0.5 text-sm sm:gap-1"
          >
            <button
              type="button"
              lang={locale === 'ar' ? 'en' : 'ar'}
              onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')}
              className={ghost}
            >
              {t('nav.language')}
            </button>
            {session.status === 'signedIn' ? (
              <button
                type="button"
                onClick={() => void signOut()}
                className={ghost}
              >
                {t('account.signOut')}
              </button>
            ) : (
              <Link to="/sign-in?next=%2Fcart" className={ghost}>
                {t('account.signIn')}
              </Link>
            )}
            <Link
              to="/cart"
              className={`${ghost} relative min-w-11 justify-center`}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="size-6"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M3 4h2l2.4 10.2a1 1 0 0 0 1 .8h8.9a1 1 0 0 0 1-.8L20 8H6" />
                <circle cx="9" cy="19.5" r="1.5" />
                <circle cx="17" cy="19.5" r="1.5" />
              </svg>
              <span className="sr-only">{t('cart.link', { count })}</span>
              {count > 0 && (
                <span
                  aria-hidden="true"
                  data-testid="cart-count"
                  className="absolute -end-0.5 top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-ink px-1 text-pill text-surface"
                >
                  {count}
                </span>
              )}
            </Link>
          </nav>
        </div>
      </header>
      <CategoryBar />
      <p role="note" className="bg-muted px-4 py-1.5 text-center text-sm">
        {DEMO ? <DemoNotice /> : t('home.notice')}
      </p>
      <main
        id="main"
        className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8"
      >
        {route.name === 'list' && <CatalogPage query={route.query} />}
        {route.name === 'product' && (
          <ProductPage key={route.slug} slug={route.slug} />
        )}
        {route.name === 'cart' && <CartPage />}
        {DEMO && SERVER_ONLY.includes(route.name) && <DemoPage />}
        {!DEMO && route.name === 'signIn' && (
          <SignInPage key="signIn" mode="signIn" next={route.next} />
        )}
        {!DEMO && route.name === 'verifyPhone' && (
          <VerifyPhonePage next={route.next} />
        )}
        {!DEMO && route.name === 'checkout' && <CheckoutPage />}
        {!DEMO && route.name === 'order' && (
          <OrderPage key={route.reference} reference={route.reference} />
        )}
        {route.name === 'notFound' && <NotFoundPage />}
      </main>
      <footer className="mt-12 border-t border-gold bg-gold-50">
        <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
          <p>
            <Wordmark name={t('app.name')} />
          </p>
          <p className="mt-2 max-w-2xl text-sm text-subtle">
            {t('home.market')}
          </p>
        </div>
      </footer>
    </div>
  );
}
