import { useMemo, useRef, useState, type FormEvent } from 'react';
import { api, ApiRefusal, orderApi, type CheckoutRequest } from '../api';
import { countryOptions, HOME_COUNTRY } from '../checkout/countries';
import {
  FEE_NOTICE_VERSION,
  feeText,
  financeMessage,
  type Method,
} from '../checkout/message';
import { PageHeading } from '../Heading';
import { useLocale } from '../i18n/locale';
import type { MessageKey } from '../i18n/messages';
import { FieldError } from '../FieldError';
import { Link, useRouter } from '../router';
import { Price } from '../Price';
import { LoadFailed } from '../LoadFailed';
import { useStore } from '../store';
import { useLoad } from '../useLoad';
import { CHOICE, FIELD, LABEL, PANEL, PRIMARY, SECONDARY } from '../ui';

const FIELDS = [
  { name: 'country', max: 2, required: true, auto: 'country' },
  { name: 'city', max: 80, required: true, auto: 'address-level2' },
  { name: 'region', max: 80, required: false, auto: 'address-level1' },
  { name: 'street', max: 120, required: true, auto: 'address-line1' },
  { name: 'building', max: 80, required: false, auto: 'address-line2' },
  { name: 'postalCode', max: 20, required: false, auto: 'postal-code' },
  { name: 'notes', max: 200, required: false, auto: 'off' },
] as const;

type FieldName = (typeof FIELDS)[number]['name'];
type Address = Record<FieldName, string>;

const EMPTY: Address = {
  country: HOME_COUNTRY,
  city: '',
  region: '',
  street: '',
  building: '',
  postalCode: '',
  notes: '',
};

const WIDE: readonly FieldName[] = ['country', 'street', 'building', 'notes'];

export function addressProblems(
  address: Address,
): Partial<Record<FieldName, MessageKey>> {
  const problems: Partial<Record<FieldName, MessageKey>> = {};
  for (const field of FIELDS) {
    const value = address[field.name].trim();
    if (field.required && value === '') {
      problems[field.name] = 'checkout.required';
    } else if (value.length > field.max) {
      problems[field.name] = 'checkout.tooLong';
    }
  }
  return problems;
}

export function checkoutError(error: unknown): MessageKey {
  if (!(error instanceof ApiRefusal)) {
    return 'checkout.error.generic';
  }
  if (error.status === 401) {
    return 'checkout.error.signIn';
  }
  if (error.status === 403 && error.code === 'phone_not_verified') {
    return 'checkout.error.phone';
  }
  const reason = error.reason ?? '';
  if (['insufficient_stock', 'unavailable', 'cart_empty'].includes(reason)) {
    return 'checkout.error.stock';
  }
  if (reason === 'open_order_limit') {
    return 'checkout.error.limit';
  }
  if (reason === 'checkout_unavailable') {
    return 'checkout.error.unavailable';
  }
  if (reason === 'fee_notice_outdated') {
    return 'checkout.error.notice';
  }
  return 'checkout.error.generic';
}

export function CheckoutPage() {
  const { locale, t } = useLocale();
  const { session, cart, loadFailed, refresh } = useStore();
  const { navigate } = useRouter();
  const [method, setMethod] = useState<Method>('PICKUP');
  const [address, setAddress] = useState<Address>(EMPTY);
  const [problems, setProblems] = useState<
    Partial<Record<FieldName, MessageKey>>
  >({});
  const [reviewing, setReviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<MessageKey | null>(null);
  const key = useRef<string | null>(null);
  const countries = useMemo(() => countryOptions(locale), [locale]);
  const options = useLoad((signal) => api.options(signal), 'options').state;
  const keyCurrency = useRef<string | null>(null);

  if (session.status === 'loading' || cart === null) {
    if (loadFailed) {
      return <LoadFailed />;
    }
    return <p aria-live="polite">{t('catalog.loading')}</p>;
  }
  if (session.status !== 'signedIn' || !session.session.phoneVerified) {
    const target =
      session.status === 'signedIn'
        ? '/verify-phone?next=%2Fcheckout'
        : '/sign-in?next=%2Fcheckout';
    return (
      <div>
        <PageHeading>{t('checkout.title')}</PageHeading>
        <p className="mt-3">{t('checkout.needSignIn')}</p>
        <p className="mt-6">
          <Link to={target} className={SECONDARY}>
            {session.status === 'signedIn'
              ? t('verify.title')
              : t('account.signIn')}
          </Link>
        </p>
      </div>
    );
  }
  const lines = cart.lines.filter((l) => l.purchasable);
  if (lines.length === 0) {
    return (
      <div>
        <PageHeading>{t('checkout.title')}</PageHeading>
        <p className="mt-3">{t('cart.empty')}</p>
        <p className="mt-6">
          <Link to="/cart" className={SECONDARY}>
            {t('cart.title')}
          </Link>
        </p>
      </div>
    );
  }

  const change = (name: FieldName, value: string) => {
    setAddress({ ...address, [name]: value });
    setReviewing(false);
  };

  const review = (event: FormEvent) => {
    event.preventDefault();
    const found = method === 'DELIVERY' ? addressProblems(address) : {};
    setProblems(found);
    setReviewing(Object.keys(found).length === 0);
    setFailure(null);
    key.current = null;
  };

  const confirm = () => {
    if (keyCurrency.current !== cart.currency) {
      key.current = null;
      keyCurrency.current = cart.currency;
    }
    key.current ??= crypto.randomUUID();
    const base = {
      checkoutKey: key.current,
      currency: cart.currency,
      consent: true,
    } as const;
    const body: CheckoutRequest =
      method === 'PICKUP'
        ? { ...base, deliveryMethod: 'PICKUP' }
        : {
            ...base,
            deliveryMethod: 'DELIVERY',
            feeNoticeVersion: FEE_NOTICE_VERSION,
            address: Object.fromEntries(
              FIELDS.map((f) => [f.name, address[f.name].trim()]).filter(
                ([, value]) => value !== '',
              ),
            ),
          };
    setBusy(true);
    setFailure(null);
    orderApi
      .checkout(body)
      .then(({ order }) => {
        navigate(`/orders/${order.reference}`);
        refresh().catch(() => undefined);
      })
      .catch((error: unknown) => setFailure(checkoutError(error)))
      .finally(() => setBusy(false));
  };

  const message = financeMessage({
    locale,
    reference: `[${t('checkout.referencePending')}]`,
    lines,
    totalFils: cart.subtotalFils,
    currency: cart.currency,
    method,
    country: method === 'DELIVERY' ? address.country : null,
  });

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeading>{t('checkout.title')}</PageHeading>
      <form onSubmit={review} noValidate className="mt-6 space-y-6">
        <div className={PANEL}>
          <fieldset>
            <legend className="mb-3 font-serif text-h2 font-bold">
              {t('checkout.method')}
            </legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {(['PICKUP', 'DELIVERY'] as const).map((m) => (
                <label
                  key={m}
                  className={`${CHOICE} min-h-12 sm:justify-center`}
                >
                  <input
                    type="radio"
                    name="method"
                    value={m}
                    checked={method === m}
                    onChange={() => {
                      setMethod(m);
                      setReviewing(false);
                    }}
                  />
                  {m === 'PICKUP'
                    ? t('checkout.pickup')
                    : t('checkout.delivery')}
                </label>
              ))}
            </div>
          </fieldset>
          {method === 'PICKUP' && (
            <p className="mt-4 text-caption text-subtle">
              {t('checkout.pickupNote')}
            </p>
          )}
        </div>
        {method === 'DELIVERY' && (
          <>
            <div className={PANEL}>
              <fieldset className="grid grid-cols-2 gap-x-3 gap-y-4 sm:gap-x-4">
                <legend className="mb-3 font-serif text-h2 font-bold">
                  {t('checkout.address')}
                </legend>
                {FIELDS.map((field) => {
                  const id = `address-${field.name}`;
                  const problem = problems[field.name];
                  return (
                    <div
                      key={field.name}
                      className={
                        WIDE.includes(field.name) ? 'col-span-2' : 'min-w-0'
                      }
                    >
                      <label htmlFor={id} className={LABEL}>
                        {t(`checkout.field.${field.name}` as MessageKey)}
                      </label>
                      {field.name === 'country' ? (
                        <select
                          id={id}
                          autoComplete={field.auto}
                          value={address.country}
                          onChange={(e) => change('country', e.target.value)}
                          className={`${FIELD} mt-1`}
                        >
                          {countries.map((c) => (
                            <option key={c.code} value={c.code}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          id={id}
                          type="text"
                          autoComplete={field.auto}
                          maxLength={field.max}
                          required={field.required}
                          aria-invalid={problem !== undefined}
                          aria-describedby={
                            problem !== undefined ? `${id}-error` : undefined
                          }
                          value={address[field.name]}
                          onChange={(e) => change(field.name, e.target.value)}
                          className={`${FIELD} mt-1`}
                        />
                      )}
                      {problem !== undefined && (
                        <FieldError id={`${id}-error`}>{t(problem)}</FieldError>
                      )}
                    </div>
                  );
                })}
              </fieldset>
            </div>
            <section
              aria-labelledby="fee-title"
              className="rounded-lg border border-gold border-s-4 bg-gold-50 p-4 text-sm sm:p-6"
            >
              <h2 id="fee-title" className="font-semibold">
                {address.country === HOME_COUNTRY
                  ? t('checkout.feeTitle')
                  : t('checkout.shippingTitle')}
              </h2>
              <p className="mt-1">{feeText(locale, address.country)}</p>
              <p className="mt-2">{t('checkout.deliveryNote')}</p>
              <p className="mt-2">{t('checkout.shipment')}</p>
            </section>
          </>
        )}
        {options.status === 'ready' && options.data.paypal && (
          <p className="text-sm text-subtle">
            {cart.currency === 'USD'
              ? t('checkout.paypalReady')
              : t('checkout.paypalSwitch')}
          </p>
        )}
        <button
          type="submit"
          className={`${PRIMARY} w-full sm:w-auto sm:min-w-60`}
        >
          {t('checkout.review')}
        </button>
      </form>
      {reviewing && (
        <section aria-labelledby="summary-title" className={`mt-8 ${PANEL}`}>
          <h2 id="summary-title" className="font-serif text-h2 font-bold">
            {t('checkout.summary')}
          </h2>
          <ul className="mt-4 divide-y divide-line">
            {lines.map((line) => (
              <li
                key={line.variantId}
                className="flex justify-between gap-4 py-3"
              >
                <span>
                  {locale === 'ar' ? line.nameAr : line.nameEn}{' '}
                  <span className="text-subtle">
                    × <bdi>{line.quantity}</bdi>
                  </span>
                </span>
                <Price
                  fils={line.lineTotalFils ?? 0}
                  currency={cart.currency}
                  className="font-semibold"
                />
              </li>
            ))}
          </ul>
          <dl className="mt-1 flex items-baseline justify-between border-t border-ink pt-4 font-semibold">
            <dt>{t('cart.subtotal')}</dt>
            <dd>
              <Price
                fils={cart.subtotalFils}
                currency={cart.currency}
                className="text-price-lg font-bold"
              />
            </dd>
          </dl>
          <h3 className="mt-8 font-semibold">{t('checkout.messagePreview')}</h3>
          <pre
            dir="auto"
            data-testid="message-preview"
            className="mt-2 whitespace-pre-wrap rounded-lg border border-line bg-muted p-4 font-sans text-sm"
          >
            {message}
          </pre>
          <p className="mt-2 text-caption text-subtle">
            {t('checkout.messageNote')}
          </p>
          <button
            type="button"
            onClick={confirm}
            disabled={busy}
            aria-busy={busy}
            className={`${PRIMARY} mt-6 w-full sm:w-auto sm:min-w-60`}
          >
            {t('checkout.confirm')}
          </button>
          <p aria-live="polite" className="mt-2 text-caption text-subtle">
            {busy ? t('checkout.confirming') : ''}
          </p>
          {failure !== null && (
            <div role="alert" className="mt-2 text-coral">
              <p>{t(failure)}</p>
              {failure === 'checkout.error.stock' && (
                <p className="mt-2">
                  <Link to="/cart" className={SECONDARY}>
                    {t('cart.title')}
                  </Link>
                </p>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
