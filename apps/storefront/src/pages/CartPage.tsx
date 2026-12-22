import { useState } from 'react';
import { ApiRefusal, cartApi, type CartLine } from '../api';
import { PageHeading } from '../Heading';
import { useLocale } from '../i18n/locale';
import type { MessageKey } from '../i18n/messages';
import { Notice } from '../Notice';
import { Price } from '../Price';
import { PRIMARY, SECONDARY } from '../ui';
import { Link, useRouter } from '../router';
import { LoadFailed } from '../LoadFailed';
import { useStore } from '../store';

const MAX_QUANTITY = 10;

export function cartError(error: unknown): MessageKey {
  const code = error instanceof ApiRefusal ? error.code : '';
  return code === 'unavailable' ||
    code === 'quantity_unavailable' ||
    code === 'cart_full'
    ? (`cart.error.${code}` as MessageKey)
    : 'cart.error.generic';
}

function describe(line: CartLine): string {
  return Object.values(line.attributes)
    .filter((v) => typeof v === 'string' || typeof v === 'number')
    .map(String)
    .join(' · ');
}

function Stepper({
  name,
  quantity,
  busy,
  onChange,
}: {
  name: string;
  quantity: number;
  busy: boolean;
  onChange: (next: number) => void;
}) {
  const { t } = useLocale();
  const button =
    'flex size-11 items-center justify-center text-ink enabled:hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-reef disabled:cursor-not-allowed disabled:opacity-40';
  const icon = {
    'aria-hidden': true,
    viewBox: '0 0 24 24',
    className: 'size-5',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round',
  } as const;
  return (
    <fieldset className="inline-flex min-w-0 items-center overflow-hidden rounded-full border border-field">
      <legend className="sr-only">{t('cart.quantityOf', { name })}</legend>
      <button
        type="button"
        aria-label={t('cart.decrease', { name })}
        disabled={busy || quantity <= 1}
        onClick={() => onChange(quantity - 1)}
        className={button}
      >
        <svg {...icon}>
          <path d="M6 12h12" />
        </svg>
      </button>
      <output className="min-w-8 text-center font-semibold tabular-nums">
        {quantity}
      </output>
      <button
        type="button"
        aria-label={t('cart.increase', { name })}
        disabled={busy || quantity >= MAX_QUANTITY}
        onClick={() => onChange(quantity + 1)}
        className={button}
      >
        <svg {...icon}>
          <path d="M12 6v12M6 12h12" />
        </svg>
      </button>
    </fieldset>
  );
}

export function CartPage() {
  const { locale, t } = useLocale();
  const { cart, setCart, session, loadFailed } = useStore();
  const { navigate } = useRouter();
  const [message, setMessage] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);

  const change = async (
    run: () => Promise<Awaited<ReturnType<typeof cartApi.get>>>,
  ) => {
    setBusy(true);
    try {
      setCart(await run());
      setMessage('cart.updated');
    } catch (error) {
      setMessage(cartError(error));
    } finally {
      setBusy(false);
    }
  };

  const proceed = () => {
    if (session.status !== 'signedIn') {
      navigate('/sign-in?next=%2Fcheckout');
    } else if (!session.session.phoneVerified) {
      navigate('/verify-phone?next=%2Fcheckout');
    } else {
      navigate('/checkout');
    }
  };

  if (loadFailed && (cart === null || session.status === 'loading')) {
    return <LoadFailed />;
  }
  if (cart === null) {
    return <p aria-live="polite">{t('catalog.loading')}</p>;
  }
  return (
    <div>
      <PageHeading>{t('cart.title')}</PageHeading>
      <Notice message={message} />
      {cart.lines.length === 0 ? (
        <div className="mt-6 flex flex-col items-start gap-4 rounded-lg border border-line p-6 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-center gap-3">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="size-6 shrink-0 text-subtle"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 4h2l2.4 10.2a1 1 0 0 0 1 .8h8.9a1 1 0 0 0 1-.8L20 8H6" />
              <circle cx="9" cy="19.5" r="1.5" />
              <circle cx="17" cy="19.5" r="1.5" />
            </svg>
            {t('cart.empty')}
          </p>
          <p>
            <Link to="/" className={SECONDARY}>
              {t('cart.keepShopping')}
            </Link>
          </p>
        </div>
      ) : (
        <div className="mt-6 lg:grid lg:grid-cols-[1fr_22rem] lg:items-start lg:gap-8">
          <div>
            <ul className="divide-y divide-line rounded-lg border border-line">
              {cart.lines.map((line) => {
                const name = locale === 'ar' ? line.nameAr : line.nameEn;
                return (
                  <li key={line.variantId} className="flex gap-4 p-4">
                    <div
                      aria-hidden="true"
                      className="size-16 shrink-0 rounded-lg border border-line bg-muted sm:size-20"
                    />
                    <div className="min-w-0 flex-1">
                      <div>
                        <Link
                          to={`/p/${line.productSlug}`}
                          className="text-body font-semibold underline decoration-field underline-offset-4 hover:decoration-ink"
                        >
                          {name}
                        </Link>
                        <p className="text-caption text-subtle empty:hidden">
                          {describe(line)}
                        </p>
                        {line.purchasable && line.unitPriceFils !== null ? (
                          <p className="mt-1 text-caption text-subtle">
                            {t('cart.unitPrice')}:{' '}
                            <Price
                              fils={line.unitPriceFils}
                              className="text-caption"
                            />
                          </p>
                        ) : (
                          <p className="mt-1 text-caption text-subtle">
                            {t('cart.notForSale')}
                          </p>
                        )}
                      </div>
                      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                        {line.purchasable && (
                          <Stepper
                            name={name}
                            quantity={Math.min(line.quantity, MAX_QUANTITY)}
                            busy={busy}
                            onChange={(next) =>
                              void change(() =>
                                cartApi.set(line.variantId, next),
                              )
                            }
                          />
                        )}
                        {line.lineTotalFils !== null && (
                          <p className="ms-auto">
                            <Price
                              fils={line.lineTotalFils}
                              className="text-price font-bold"
                            />
                          </p>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={t('cart.removeOf', { name })}
                          onClick={() =>
                            void change(() => cartApi.remove(line.variantId))
                          }
                          className="inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-sm font-semibold text-coral hover:bg-muted focus-visible:outline-2 focus-visible:outline-reef disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 24 24"
                            className="size-4"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12M9 7V4h6v3" />
                          </svg>
                          {t('cart.remove')}
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="mt-4 text-caption text-subtle">
              {t('cart.nextStep')}
            </p>
          </div>
          <section
            data-testid="summary"
            className="sticky bottom-0 z-10 -mx-4 mt-6 flex items-center justify-between gap-4 bg-surface px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-float sm:-mx-6 sm:px-6 lg:top-24 lg:bottom-auto lg:mx-0 lg:mt-0 lg:block lg:rounded-lg lg:border lg:border-line lg:bg-surface lg:p-6 lg:shadow-none"
          >
            <dl className="flex items-baseline gap-2 lg:justify-between lg:border-b lg:border-line lg:pb-4">
              <dt className="text-caption text-subtle lg:text-body">
                {t('cart.subtotal')}
              </dt>
              <dd>
                <Price
                  fils={cart.subtotalFils}
                  className="text-price font-bold lg:text-price-lg"
                />
              </dd>
            </dl>
            <button
              type="button"
              onClick={proceed}
              disabled={cart.itemCount === 0 || session.status === 'loading'}
              className={`${PRIMARY} lg:mt-6 lg:w-full`}
            >
              {t('cart.continue')}
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
