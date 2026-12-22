import { useState } from 'react';
import { api, cartApi, imageUrl, type Variant } from '../api';
import { PageHeading } from '../Heading';
import { useLocale } from '../i18n/locale';
import { Notice } from '../Notice';
import { Price } from '../Price';
import { ALERT, CHOICE, PRIMARY, SECONDARY } from '../ui';
import { Link, listHref } from '../router';
import type { MessageKey } from '../i18n/messages';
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
  const { state, retry } = useLoad((signal) => api.product(slug, signal), slug);
  const [chosen, setChosen] = useState<string | null>(null);
  const [picture, setPicture] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const { cart, setCart } = useStore();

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
          <ul className="mt-3 flex flex-wrap gap-3">
            {product.images.map((image, index) => (
              <li key={image.id}>
                <button
                  type="button"
                  aria-label={t('product.imageOf', {
                    n: index + 1,
                    total: product.images.length,
                  })}
                  aria-pressed={main?.id === image.id}
                  onClick={() => setPicture(index)}
                  className="relative size-20 overflow-hidden rounded-md border border-field bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink aria-pressed:border-gold-700 aria-pressed:ring-2 aria-pressed:ring-gold-700"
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
        <p className="mt-4 max-w-prose text-subtle empty:hidden">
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
        {selected !== undefined && (
          <dl className="mt-6 border-t border-line pt-6">
            <dt className="text-caption text-subtle">{t('product.price')}</dt>
            <dd aria-live="polite">
              <Price
                fils={selected.priceFils}
                className="text-price-lg font-bold"
              />
            </dd>
            <dd
              data-testid="stock"
              className={`mt-1 inline-flex items-center gap-2 text-caption font-semibold ${selected.available ? 'text-success' : 'text-subtle'}`}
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
            className="mt-6 flex flex-wrap items-end gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              const inCart =
                cart?.lines.find((l) => l.variantId === selected.id)
                  ?.quantity ?? 0;
              setBusy(true);
              cartApi
                .set(selected.id, Math.min(10, inCart + quantity))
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
            <label className="text-caption font-semibold text-subtle">
              <span className="mb-1 block">{t('cart.quantity')}</span>
              <span className="relative block">
                <select
                  value={quantity}
                  onChange={(e) => setQuantity(Number(e.target.value))}
                  className="h-12 w-24 cursor-pointer appearance-none rounded-full border border-field bg-surface ps-5 pe-10 text-base font-semibold text-ink tabular-nums"
                >
                  {Array.from({ length: 10 }, (_, i) => i + 1).map((q) => (
                    <option key={q} value={q}>
                      {q}
                    </option>
                  ))}
                </select>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="pointer-events-none absolute end-4 top-1/2 size-4 -translate-y-1/2 text-ink"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </span>
            </label>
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
        <p className="mt-4 border-t border-line pt-2">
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
