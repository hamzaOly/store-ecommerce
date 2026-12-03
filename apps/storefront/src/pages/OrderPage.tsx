import { useState } from 'react';
import { orderApi, type CartLine, type Order } from '../api';
import { financeMessage, whatsappHref } from '../checkout/message';
import { PageHeading } from '../Heading';
import { useLocale } from '../i18n/locale';
import { Link } from '../router';
import { Price } from '../Price';
import { useStore } from '../store';
import { PRIMARY, SECONDARY } from '../ui';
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
      <div>
        <PageHeading>{t('order.title')}</PageHeading>
        <p className="mt-3">{t('order.needSignIn')}</p>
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
      <div role="alert" className="rounded border border-line bg-muted p-4">
        <p>{t('order.loadError')}</p>
        <button
          type="button"
          onClick={retry}
          className="mt-2 min-h-11 rounded border border-line px-3"
        >
          {t('catalog.retry')}
        </button>
      </div>
    );
  }

  const { order, financeWhatsappE164 } = state.data;
  const text = financeMessage({
    locale,
    reference: order.reference,
    lines: asLines(order),
    totalFils: order.productsTotalFils,
    method: order.deliveryMethod,
  });
  const href = whatsappHref(financeWhatsappE164 ?? '', text);
  const time =
    order.holdsUntil === null
      ? ''
      : new Intl.DateTimeFormat(locale === 'ar' ? 'ar-KW-u-nu-latn' : 'en-GB', {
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
      <PageHeading>{t('order.title')}</PageHeading>
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
        <dt className="text-subtle">{t('order.reference')}</dt>
        <dd>
          <strong dir="ltr" data-testid="reference" className="tabular-nums">
            {order.reference}
          </strong>
        </dd>
        <dt className="text-subtle">{t('order.total')}</dt>
        <dd>
          <Price fils={order.productsTotalFils} className="font-bold" />
        </dd>
      </dl>
      <p className="mt-4">{t('order.saved')}</p>
      {received ? (
        <p className="mt-2" data-testid="order-state">
          {t('order.received')}
        </p>
      ) : order.holds === 'ACTIVE' ? (
        <p className="mt-2" data-testid="order-state">
          {t('order.holdActive', { time })}
        </p>
      ) : order.holds === 'RELEASED' ? (
        <p role="alert" className="mt-2 text-coral" data-testid="order-state">
          {t('order.holdReleased')}
        </p>
      ) : null}
      {order.deliveryMethod === 'DELIVERY' && (
        <p className="mt-2 text-caption text-subtle">
          {t('checkout.deliveryNote')}
        </p>
      )}
      <section aria-labelledby="send-title" className="mt-8">
        <h2 id="send-title" className="text-lg font-semibold">
          {t('order.sendTitle')}
        </h2>
        <h3 className="mt-3 font-semibold">{t('order.messageTitle')}</h3>
        <pre
          dir="auto"
          data-testid="message-text"
          className="mt-2 whitespace-pre-wrap rounded-md bg-muted p-3 font-sans text-sm"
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
              className={`${PRIMARY} w-full sm:w-auto`}
            >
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
      <p className="mt-8">
        <Link to="/" className={SECONDARY}>
          {t('order.continue')}
        </Link>
      </p>
    </div>
  );
}
