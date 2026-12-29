import { useState } from 'react';
import { api, cartApi, imageUrl, type Variant } from '../api';
import { PageHeading } from '../Heading';
import { useLocale } from '../i18n/locale';
import { Notice } from '../Notice';
import { Price } from '../Price';
import { ALERT, CHOICE, PRIMARY, SECONDARY } from '../ui';
import { Link, listHref } from '../router';
import type { MessageKey } from '../i18n/messages';
import { MAX_QUANTITY, Stepper } from '../Stepper';
import { useStore } from '../store';
import { useLoad } from '../useLoad';
import { cartError } from './CartPage';
import { NotFoundPage } from './NotFoundPage';

function label(variant: Variant): string {
  const parts = Object.values(variant.attributes)
    .filter((v) => typeof v === 'string' || typeof v === 'number')
    .map(String);
  return parts.length > 0 ? parts.join(' · ') : '—';
}

export function ProductPage({ slug }: { slug: string }) {
  const { locale, t } = useLocale();
  const { cart, setCart, currency } = useStore();
  const { state, retry } = useLoad(
    (signal) => api.product(slug, currency, signal),
    `${currency}:${slug}`,
  );
  const [chosen, setChosen] = useState<string | null>(null);
  const [picture, setPicture] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);

  if (state.status === 'error' && state.code === 404) {
    return <NotFoundPage />;
  }
  if (state.status === 'error') {
    return (
      <div role="alert" className={ALERT}>
        <p>{t('product.loadError')}</p>
        <button type="button" onClick={retry} className={`mt-2 ${SECONDARY}`}>
          {t('catalog.retry')}
        </button>
      </div>
    );
  }
  if (state.status === 'loading') {
    return <p aria-live="polite">{t('catalog.loading')}</p>;
  }
  const product = state.data;
  const selected =
    product.variants.find((v) => v.id === chosen) ?? product.variants[0];
  const name = locale === 'ar' ? product.nameAr : product.nameEn;
  const main = product.images[Math.min(picture, product.images.length - 1)];
  const categoryName =
    locale === 'ar' ? product.category.nameAr : product.category.nameEn;

  return (
    <article className="grid gap-8 md:grid-cols-2 lg:gap-12">
      <div>
        <div
          aria-hidden={main === undefined ? 'true' : undefined}
          data-testid="gallery"
          className={`relative aspect-square overflow-hidden rounded-lg border border-line ${main === undefined ? 'bg-muted' : 'bg-surface'}`}
        >
          {main === undefined && (
            <svg
              viewBox="0 0 24 24"
              className="absolute inset-0 m-auto size-16 text-line"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <circle cx="9" cy="10" r="2" />
              <path d="m21 16-5-5-9 9" />
            </svg>
          )}
          {main !== undefined && (
            <img
              key={main.id}
              src={imageUrl(product.slug, main.id)}
              alt={name}
              fetchPriority="high"
              decoding="async"
              className="absolute inset-0 size-full object-contain"
            />
          )}
        </div>
        {product.images.length > 1 && (
          <ul className="-mx-4 mt-3 flex gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0 [&::-webkit-scrollbar]:hidden">
            {product.images.map((image, index) => (
              <li key={image.id} className="shrink-0">
                <button
                  type="button"
                  aria-label={t('product.imageOf', {
                    n: index + 1,
                    total: product.images.length,
                  })}
                  aria-pressed={main?.id === image.id}
                  onClick={() => setPicture(index)}
                  className="relative size-16 overflow-hidden rounded-md border border-field bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink aria-pressed:border-gold-700 aria-pressed:ring-2 aria-pressed:ring-gold-700 sm:size-20"
                >
                  <img
                    src={imageUrl(product.slug, image.id)}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="absolute inset-0 size-full object-contain"
                  />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <nav aria-label={t('product.back')} className="mb-2 text-sm">
          <Link
            to={listHref({
              category: product.category.slug,
              sort: 'newest',
              page: 1,
            })}
            className="inline-flex min-h-11 items-center gap-1 rounded-md font-semibold text-gold-700 hover:underline"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="size-4 rtl:-scale-x-100"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m15 6-6 6 6 6" />
            </svg>
            {categoryName}
          </Link>
        </nav>
        <PageHeading key={slug}>{name}</PageHeading>
        <p className="mt-4 max-w-prose leading-7 text-subtle empty:hidden">
          {locale === 'ar' ? product.descriptionAr : product.descriptionEn}
        </p>
        {product.variants.length > 1 && (
          <div className="mt-6 border-t border-line pt-6">
            <fieldset>
              <legend className="mb-2 font-semibold">
                {t('product.options')}
              </legend>
              <div className="flex flex-wrap gap-2">
                {product.variants.map((v) => (
                  <label key={v.id} className={CHOICE}>
                    <input
                      type="radio"
                      name="variant"
                      value={v.id}
                      checked={selected?.id === v.id}
                      onChange={() => setChosen(v.id)}
                    />
                    {label(v)}
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
        )}
        <div className="mt-6 rounded-lg border border-line bg-surface p-4 pb-2 sm:p-6 sm:pb-4">
          {selected !== undefined && (
            <dl className="grid grid-cols-[1fr_auto] items-end gap-x-3">
              <dt className="col-start-1 text-caption text-subtle">
                {t('product.price')}
              </dt>
              <dd aria-live="polite" className="col-start-1">
                <Price
                  fils={selected.priceFils}
                  currency={product.currency}
                  className="text-price-lg font-bold"
                />
              </dd>
              <dd
                data-testid="stock"
                className={`col-start-2 row-start-2 mb-1.5 inline-flex items-center gap-2 rounded-full bg-muted px-3 py-1 text-caption font-semibold ${selected.available ? 'text-success' : 'text-subtle'}`}
              >
                <span
                  aria-hidden="true"
                  className="size-2 rounded-full bg-current"
                />
                {selected.available
                  ? t('catalog.available')
                  : t('catalog.unavailable')}
              </dd>
            </dl>
          )}
          {selected?.available === true && (
            <form
              className="mt-5 flex flex-wrap items-end gap-3 border-t border-line pt-5"
              onSubmit={(event) => {
                event.preventDefault();
                const inCart =
                  cart?.lines.find((l) => l.variantId === selected.id)
                    ?.quantity ?? 0;
                setBusy(true);
                cartApi
                  .set(
                    selected.id,
                    Math.min(MAX_QUANTITY, inCart + quantity),
                    currency,
                  )
                  .then(
                    (next) => {
                      setCart(next);
                      setNotice('cart.added');
                    },
                    (error: unknown) => setNotice(cartError(error)),
                  )
                  .finally(() => setBusy(false));
              }}
            >
              <div>
                <span
                  aria-hidden="true"
                  className="mb-1 block text-caption font-semibold text-subtle"
                >
                  {t('cart.quantity')}
                </span>
                <Stepper
                  name={name}
                  quantity={quantity}
                  busy={busy}
                  onChange={setQuantity}
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                aria-busy={busy}
                className={`${PRIMARY} min-w-40 flex-1`}
              >
                {busy && (
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="size-5 animate-spin motion-reduce:animate-none"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3"
                    strokeLinecap="round"
                  >
                    <path d="M12 3a9 9 0 1 0 9 9" />
                  </svg>
                )}
                {t('product.add')}
              </button>
            </form>
          )}
          <Notice message={notice} />
        </div>
        <p className="mt-6">
          <Link
            to="/"
            className="inline-flex min-h-11 items-center gap-1 rounded-md text-sm font-semibold text-gold-700 hover:underline"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="size-4 rtl:-scale-x-100"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m15 6-6 6 6 6" />
            </svg>
            {t('product.back')}
          </Link>
        </p>
      </div>
    </article>
  );
}
