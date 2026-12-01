import { useState, type FormEvent } from 'react';
import { FINANCE_TEXT, financeMessage, type Method } from '../checkout/message';
import { PageHeading } from '../Heading';
import { useLocale } from '../i18n/locale';
import type { MessageKey } from '../i18n/messages';
import { formatKwd } from '../i18n/money';
import { Link } from '../router';
import { useStore } from '../store';

const FIELDS = [
  { name: 'area', max: 60, required: true },
  { name: 'block', max: 10, required: true },
  { name: 'street', max: 60, required: true },
  { name: 'avenue', max: 60, required: false },
  { name: 'building', max: 20, required: true },
  { name: 'floor', max: 10, required: false },
  { name: 'apartment', max: 10, required: false },
  { name: 'notes', max: 200, required: false },
] as const;

type FieldName = (typeof FIELDS)[number]['name'];
type Address = Record<FieldName, string>;

const EMPTY: Address = {
  area: '',
  block: '',
  street: '',
  avenue: '',
  building: '',
  floor: '',
  apartment: '',
  notes: '',
};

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

export function CheckoutPage() {
  const { locale, t } = useLocale();
  const { session, cart } = useStore();
  const [method, setMethod] = useState<Method>('PICKUP');
  const [address, setAddress] = useState<Address>(EMPTY);
  const [problems, setProblems] = useState<
    Partial<Record<FieldName, MessageKey>>
  >({});
  const [reviewing, setReviewing] = useState(false);

  if (session.status === 'loading' || cart === null) {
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
          <Link to={target} className="underline">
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
          <Link to="/cart" className="underline">
            {t('cart.title')}
          </Link>
        </p>
      </div>
    );
  }

  const review = (event: FormEvent) => {
    event.preventDefault();
    const found = method === 'DELIVERY' ? addressProblems(address) : {};
    setProblems(found);
    setReviewing(Object.keys(found).length === 0);
  };

  const message = financeMessage({
    locale,
    reference: `[${t('checkout.referencePending')}]`,
    lines,
    totalFils: cart.subtotalFils,
    method,
  });

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeading>{t('checkout.title')}</PageHeading>
      <form onSubmit={review} noValidate className="mt-6">
        <fieldset>
          <legend className="mb-2 font-semibold">{t('checkout.method')}</legend>
          {(['PICKUP', 'DELIVERY'] as const).map((m) => (
            <label key={m} className="flex min-h-11 items-center gap-2">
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
              {m === 'PICKUP' ? t('checkout.pickup') : t('checkout.delivery')}
            </label>
          ))}
        </fieldset>
        {method === 'PICKUP' ? (
          <p className="mt-4 text-sm text-subtle">{t('checkout.pickupNote')}</p>
        ) : (
          <>
            <fieldset className="mt-6 grid gap-4 sm:grid-cols-2">
              <legend className="mb-2 font-semibold">
                {t('checkout.address')}
              </legend>
              {FIELDS.map((field) => {
                const id = `address-${field.name}`;
                const problem = problems[field.name];
                return (
                  <div
                    key={field.name}
                    className={field.name === 'notes' ? 'sm:col-span-2' : ''}
                  >
                    <label htmlFor={id} className="block text-sm">
                      {t(`checkout.field.${field.name}` as MessageKey)}
                    </label>
                    <input
                      id={id}
                      type="text"
                      maxLength={field.max}
                      required={field.required}
                      aria-invalid={problem !== undefined}
                      aria-describedby={
                        problem !== undefined ? `${id}-error` : undefined
                      }
                      value={address[field.name]}
                      onChange={(e) => {
                        setAddress({
                          ...address,
                          [field.name]: e.target.value,
                        });
                        setReviewing(false);
                      }}
                      className="mt-1 min-h-11 w-full rounded border border-line px-3"
                    />
                    {problem !== undefined && (
                      <p id={`${id}-error`} className="mt-1 text-sm">
                        {t(problem)}
                      </p>
                    )}
                  </div>
                );
              })}
            </fieldset>
            <section
              aria-labelledby="fee-title"
              className="mt-6 rounded border border-line bg-muted p-4 text-sm"
            >
              <h2 id="fee-title" className="font-semibold">
                {t('checkout.feeTitle')}
              </h2>
              <p className="mt-1">{FINANCE_TEXT[locale].fee}</p>
              <p className="mt-2">{t('checkout.deliveryNote')}</p>
              <p className="mt-2">{t('checkout.shipment')}</p>
            </section>
          </>
        )}
        <button
          type="submit"
          className="mt-6 min-h-11 w-full rounded bg-accent px-4 text-surface sm:w-auto"
        >
          {t('checkout.review')}
        </button>
      </form>
      {reviewing && (
        <section
          aria-labelledby="summary-title"
          className="mt-8 border-t border-line pt-6"
        >
          <h2 id="summary-title" className="text-lg font-semibold">
            {t('checkout.summary')}
          </h2>
          <ul className="mt-3">
            {lines.map((line) => (
              <li
                key={line.variantId}
                className="flex justify-between gap-4 py-1"
              >
                <span>
                  {locale === 'ar' ? line.nameAr : line.nameEn} ×{' '}
                  {line.quantity}
                </span>
                <span>{formatKwd(line.lineTotalFils ?? 0, locale)}</span>
              </li>
            ))}
          </ul>
          <dl className="mt-3 flex justify-between font-semibold">
            <dt>{t('cart.subtotal')}</dt>
            <dd>{formatKwd(cart.subtotalFils, locale)}</dd>
          </dl>
          <h3 className="mt-6 font-semibold">{t('checkout.messagePreview')}</h3>
          <pre
            dir="auto"
            data-testid="message-preview"
            className="mt-2 whitespace-pre-wrap rounded border border-line bg-muted p-3 font-sans text-sm"
          >
            {message}
          </pre>
          <p className="mt-2 text-sm text-subtle">
            {t('checkout.messageNote')}
          </p>
          <button
            type="button"
            disabled
            aria-describedby="confirm-soon"
            className="mt-6 min-h-11 w-full rounded bg-accent px-4 text-surface opacity-50 sm:w-auto"
          >
            {t('checkout.confirm')}
          </button>
          <p id="confirm-soon" className="mt-2 text-sm text-subtle">
            {t('checkout.confirmSoon')}
          </p>
        </section>
      )}
    </div>
  );
}
