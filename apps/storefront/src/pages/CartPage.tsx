import { useState } from 'react';
import { ApiRefusal, cartApi, type CartLine } from '../api';
import { PageHeading } from '../Heading';
import { useLocale } from '../i18n/locale';
import type { MessageKey } from '../i18n/messages';
import { Notice } from '../Notice';
import { Price } from '../Price';
import { Link, useRouter } from '../router';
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
  const { cart, setCart, session } = useStore();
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

  if (cart === null) {
    return <p aria-live="polite">{t('catalog.loading')}</p>;
  }
  return (
    <div>
      <PageHeading>{t('cart.title')}</PageHeading>
      <Notice message={message} />
      {cart.lines.length === 0 ? (
        <div className="mt-4">
          <p>{t('cart.empty')}</p>
          <p className="mt-6">
            <Link
              to="/"
              className="inline-flex min-h-11 items-center rounded-md border border-reef bg-surface px-4 text-reef focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-reef"
            >
              {t('cart.keepShopping')}
            </Link>
          </p>
        </div>
      ) : (
        <div className="mt-4 lg:grid lg:grid-cols-[1fr_20rem] lg:items-start lg:gap-8">
          <div>
            <ul className="divide-y divide-line border-y border-line">
              {cart.lines.map((line) => {
                const name = locale === 'ar' ? line.nameAr : line.nameEn;
                return (
                  <li key={line.variantId} className="py-4">
                    <div className="flex gap-3">
                      <div
                        aria-hidden="true"
                        className="size-16 shrink-0 rounded-md bg-muted"
                      />
                      <div className="min-w-0 flex-1">
                        <Link
                          to={`/p/${line.productSlug}`}
                          className="text-title-sm font-semibold underline"
                        >
                          {name}
                        </Link>
                        <p className="text-caption text-subtle">
                          {describe(line)}
                        </p>
                        {line.purchasable && line.unitPriceFils !== null ? (
                          <p className="text-caption">
                            {t('cart.unitPrice')}:{' '}
                            <Price
                              fils={line.unitPriceFils}
                              className="text-caption"
                            />
                          </p>
                        ) : (
                          <p className="text-caption text-subtle">
                            {t('cart.notForSale')}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                      {line.purchasable && (
                        <Stepper
                          name={name}
                          quantity={Math.min(line.quantity, MAX_QUANTITY)}
                          busy={busy}
                          onChange={(next) =>
                            void change(() => cartApi.set(line.variantId, next))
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
                        className="min-h-11 rounded-md px-2 text-sm text-coral hover:underline focus-visible:outline-2 focus-visible:outline-reef disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {t('cart.remove')}
                      </button>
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
            className="sticky bottom-0 z-10 -mx-4 mt-6 flex items-center justify-between gap-4 bg-surface px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-float sm:-mx-6 sm:px-6 lg:top-24 lg:bottom-auto lg:mx-0 lg:mt-0 lg:block lg:rounded-lg lg:bg-muted lg:p-4 lg:shadow-none"
          >
            <dl className="flex items-baseline gap-2 lg:justify-between">
              <dt className="text-caption text-subtle lg:text-body">
                {t('cart.subtotal')}
              </dt>
              <dd>
                <Price
                  fils={cart.subtotalFils}
                  className="text-price font-bold"
                />
              </dd>
            </dl>
            <button
              type="button"
              onClick={proceed}
              disabled={cart.itemCount === 0 || session.status === 'loading'}
              className="h-12 rounded-md bg-reef px-6 font-semibold text-surface transition-colors duration-150 hover:bg-reef-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-reef enabled:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 lg:mt-4 lg:w-full"
            >
              {t('cart.continue')}
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
