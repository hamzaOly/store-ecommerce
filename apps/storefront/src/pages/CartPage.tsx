import { useState } from 'react';
import { ApiRefusal, cartApi, type CartLine } from '../api';
import { PageHeading } from '../Heading';
import { useLocale } from '../i18n/locale';
import type { MessageKey } from '../i18n/messages';
import { formatKwd } from '../i18n/money';
import { Link, useRouter } from '../router';
import { useStore } from '../store';

const QUANTITIES = Array.from({ length: 10 }, (_, i) => i + 1);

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
      <p aria-live="polite" className="mt-2 min-h-6 text-sm">
        {message !== null && t(message)}
      </p>
      {cart.lines.length === 0 ? (
        <p className="mt-4">{t('cart.empty')}</p>
      ) : (
        <>
          <ul className="mt-4 divide-y divide-line border-y border-line">
            {cart.lines.map((line) => {
              const name = locale === 'ar' ? line.nameAr : line.nameEn;
              return (
                <li
                  key={line.variantId}
                  className="flex flex-wrap items-center gap-4 py-4"
                >
                  <div className="min-w-0 flex-1">
                    <Link
                      to={`/p/${line.productSlug}`}
                      className="font-semibold underline"
                    >
                      {name}
                    </Link>
                    <p className="text-sm text-subtle">{describe(line)}</p>
                    {line.purchasable && line.unitPriceFils !== null ? (
                      <p className="text-sm">
                        {t('cart.unitPrice')}:{' '}
                        {formatKwd(line.unitPriceFils, locale)}
                      </p>
                    ) : (
                      <p className="text-sm text-subtle">
                        {t('cart.notForSale')}
                      </p>
                    )}
                  </div>
                  {line.purchasable && (
                    <select
                      aria-label={t('cart.quantityOf', { name })}
                      value={Math.min(line.quantity, 10)}
                      disabled={busy}
                      onChange={(e) =>
                        void change(() =>
                          cartApi.set(line.variantId, Number(e.target.value)),
                        )
                      }
                      className="min-h-11 rounded border border-line bg-surface px-2"
                    >
                      {QUANTITIES.map((q) => (
                        <option key={q} value={q}>
                          {q}
                        </option>
                      ))}
                    </select>
                  )}
                  {line.lineTotalFils !== null && (
                    <p className="w-28 text-end font-semibold">
                      {formatKwd(line.lineTotalFils, locale)}
                    </p>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={t('cart.removeOf', { name })}
                    onClick={() =>
                      void change(() => cartApi.remove(line.variantId))
                    }
                    className="min-h-11 rounded border border-line px-3 text-sm"
                  >
                    {t('cart.remove')}
                  </button>
                </li>
              );
            })}
          </ul>
          <dl className="mt-6 flex justify-between text-lg font-semibold">
            <dt>{t('cart.subtotal')}</dt>
            <dd>{formatKwd(cart.subtotalFils, locale)}</dd>
          </dl>
          <p className="mt-2 text-sm text-subtle">{t('cart.nextStep')}</p>
          <button
            type="button"
            onClick={proceed}
            disabled={cart.itemCount === 0 || session.status === 'loading'}
            className="mt-6 min-h-11 w-full rounded bg-accent px-4 text-surface disabled:opacity-50 sm:w-auto"
          >
            {t('cart.continue')}
          </button>
        </>
      )}
    </div>
  );
}
