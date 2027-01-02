import { useState } from 'react';
import { orderApi, type CartLine, type Order } from '../api';
import { financeMessage, whatsappHref } from '../checkout/message';
import { PageHeading } from '../Heading';
import { useLocale } from '../i18n/locale';
import { Link } from '../router';
import { Price } from '../Price';
import { isPaid, PayPalPanel } from '../PayPalPanel';
import { useStore } from '../store';
import { ALERT, PANEL, PRIMARY, SECONDARY } from '../ui';
import { useLoad } from '../useLoad';
import { NotFoundPage } from './NotFoundPage';

function asLines(order: Order): CartLine[] {
  return order.items.map((item) => ({
    variantId: item.variantId,
    productSlug: '',
    nameAr: item.nameAr,
    nameEn: item.nameEn,
    attributes: item.attributes,
    quantity: item.quantity,
    unitPriceFils: item.unitPriceFils,
    lineTotalFils: item.lineTotalFils,
    purchasable: true,
  }));
}

export function OrderPage({ reference }: { reference: string }) {
  const { locale, t } = useLocale();
  const { session } = useStore();
  const [opened, setOpened] = useState(false);
  const { state, retry } = useLoad(
    (signal) => orderApi.get(reference, signal),
    `${reference}:${session.status}`,
  );

  if (session.status === 'loading') {
    return <p aria-live="polite">{t('catalog.loading')}</p>;
  }
  if (session.status !== 'signedIn') {
    return (
      <div className="mx-auto max-w-md sm:mt-4 sm:rounded-lg sm:border sm:border-line sm:p-8">
        <PageHeading>{t('order.title')}</PageHeading>
        <p className="mt-3 text-subtle">{t('order.needSignIn')}</p>
        <p className="mt-6">
          <Link
            to={`/sign-in?next=${encodeURIComponent(`/orders/${reference}`)}`}
            className={SECONDARY}
          >
            {t('account.signIn')}
          </Link>
        </p>
      </div>
    );
  }
  if (state.status === 'loading') {
    return <p aria-live="polite">{t('catalog.loading')}</p>;
  }
  if (state.status === 'error' && state.code === 404) {
    return <NotFoundPage />;
  }
  if (state.status === 'error') {
    return (
      <div role="alert" className={ALERT}>
        <p>{t('order.loadError')}</p>
        <button type="button" onClick={retry} className={`mt-2 ${SECONDARY}`}>
          {t('catalog.retry')}
        </button>
      </div>
    );
  }

  const { order, financeWhatsappE164 } = state.data;
  const paid = isPaid(order);
  const text = financeMessage({
    locale,
    reference: order.reference,
    lines: asLines(order),
    totalFils: order.productsTotalFils,
    currency: order.currency,
    method: order.deliveryMethod,
    country: order.destinationCountry,
    paid,
  });
  const href = whatsappHref(financeWhatsappE164 ?? '', text);
  const time =
    order.holdsUntil === null
      ? ''
      : new Intl.DateTimeFormat(locale === 'ar' ? 'ar-JO-u-nu-latn' : 'en-GB', {
          hour: '2-digit',
          minute: '2-digit',
        }).format(new Date(order.holdsUntil));
  const received = order.communicationStatus === 'MESSAGE_MANUALLY_CONFIRMED';

  const record = () => {
    setOpened(true);
    orderApi.linkOpened(order.reference).catch(() => undefined);
  };

  return (
    <div className="mx-auto max-w-2xl">
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-gold-50 text-gold-700"
        >
          <svg
            viewBox="0 0 24 24"
            className="size-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m5 12.5 4.5 4.5L19 7.5" />
          </svg>
        </span>
        <PageHeading>{t('order.title')}</PageHeading>
      </div>
      <div className="mt-6 rounded-lg border border-gold bg-gold-50 p-4 sm:p-6">
        <dl className="grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-caption font-semibold text-subtle">
              {t('order.reference')}
            </dt>
            <dd className="mt-1">
              <strong
                dir="ltr"
                data-testid="reference"
                className="text-h2 font-bold tracking-wide tabular-nums"
              >
                {order.reference}
              </strong>
            </dd>
          </div>
          <div>
            <dt className="text-caption font-semibold text-subtle">
              {t('order.total')}
            </dt>
            <dd className="mt-1">
              <Price
                fils={order.productsTotalFils}
                currency={order.currency}
                className="text-price-lg font-bold"
              />
            </dd>
          </div>
        </dl>
        <p className="mt-4 border-t border-gold pt-4">{t('order.saved')}</p>
      </div>
      {received || paid ? (
        <p
          className="mt-4 flex items-start gap-3 rounded-lg border p-4 border-line bg-muted"
          data-testid="order-state"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="mt-0.5 size-5 shrink-0 text-success"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m5 12.5 4.5 4.5L19 7.5" />
          </svg>
          {paid ? t('order.paid') : t('order.received')}
        </p>
      ) : order.holds === 'ACTIVE' ? (
        <p
          className="mt-4 flex items-start gap-3 rounded-lg border p-4 border-line bg-muted"
          data-testid="order-state"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="mt-0.5 size-5 shrink-0 text-gold-700"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" />
          </svg>
          {t('order.holdActive', { time })}
        </p>
      ) : order.holds === 'RELEASED' ? (
        <p
          role="alert"
          className="mt-4 flex items-start gap-3 rounded-lg border p-4 border-coral bg-surface text-coral"
          data-testid="order-state"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="mt-0.5 size-5 shrink-0"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 4 2.5 20h19z" />
            <path d="M12 10v4M12 17h.01" />
          </svg>
          {t('order.holdReleased')}
        </p>
      ) : null}
      {order.deliveryMethod === 'DELIVERY' && (
        <p className="mt-2 text-caption text-subtle">
          {t('checkout.deliveryNote')}
        </p>
      )}
      {!paid && <PayPalPanel order={order} onPaid={retry} />}
      <section aria-labelledby="send-title" className={`mt-6 ${PANEL}`}>
        <h2 id="send-title" className="font-serif text-h2 font-bold">
          {t('order.sendTitle')}
        </h2>
        <h3 className="mt-3 font-semibold">{t('order.messageTitle')}</h3>
        <pre
          dir="auto"
          data-testid="message-text"
          className="mt-2 whitespace-pre-wrap rounded-lg border border-line bg-muted p-4 font-sans text-sm"
        >
          {text}
        </pre>
        <p className="mt-2 text-caption text-subtle">
          {t('checkout.messageNote')}
        </p>
        {href === null ? (
          <p role="note" className="mt-4">
            {t('order.noContact')}
          </p>
        ) : (
          <div className="mt-4 flex flex-wrap gap-3">
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={record}
              className={`${PRIMARY} w-full sm:w-auto sm:min-w-60`}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="size-5 shrink-0"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M4 5h16v11H9l-5 4z" />
              </svg>
              {t('order.send')}
            </a>
            {opened && (
              <button
                type="button"
                onClick={() => {
                  record();
                  window.open(href, '_blank', 'noopener,noreferrer');
                }}
                className={SECONDARY}
              >
                {t('order.retry')}
              </button>
            )}
          </div>
        )}
      </section>
      <p className="mt-6">
        <Link to="/" className={SECONDARY}>
          {t('order.continue')}
        </Link>
      </p>
    </div>
  );
}
