import { useState } from 'react';
import { api, cartApi, type Variant } from '../api';
import { PageHeading } from '../Heading';
import { useLocale } from '../i18n/locale';
import { kwdParts } from '../i18n/money';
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
  const [quantity, setQuantity] = useState(1);
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const { cart, setCart } = useStore();

  if (state.status === 'error' && state.code === 404) {
    return <NotFoundPage />;
  }
  if (state.status === 'error') {
    return (
      <div role="alert" className="rounded border border-line bg-muted p-4">
        <p>{t('product.loadError')}</p>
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
  if (state.status === 'loading') {
    return <p aria-live="polite">{t('catalog.loading')}</p>;
  }
  const product = state.data;
  const selected =
    product.variants.find((v) => v.id === chosen) ?? product.variants[0];
  const name = locale === 'ar' ? product.nameAr : product.nameEn;
  const categoryName =
    locale === 'ar' ? product.category.nameAr : product.category.nameEn;

  return (
    <article className="grid gap-6 md:grid-cols-2">
      <div aria-hidden="true" className="aspect-square rounded-md bg-muted" />
      <div>
        <nav aria-label={t('product.back')} className="mb-3 text-sm">
          <Link
            to={listHref({
              category: product.category.slug,
              sort: 'newest',
              page: 1,
            })}
            className="underline"
          >
            {categoryName}
          </Link>
        </nav>
        <PageHeading key={slug}>{name}</PageHeading>
        <p className="mt-3 text-subtle">
          {locale === 'ar' ? product.descriptionAr : product.descriptionEn}
        </p>
        {product.variants.length > 1 && (
          <fieldset className="mt-6">
            <legend className="mb-2 font-semibold">
              {t('product.options')}
            </legend>
            <div className="flex flex-wrap gap-2">
              {product.variants.map((v) => (
                <label
                  key={v.id}
                  className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-field px-3 has-[:checked]:border-reef has-[:checked]:bg-lagoon-50 has-[:checked]:font-semibold has-[:checked]:text-reef has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-reef"
                >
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
        )}
        {selected !== undefined && (
          <dl className="mt-6">
            <dt className="text-sm text-subtle">{t('product.price')}</dt>
            <dd aria-live="polite">
              <bdi
                data-testid="price"
                className="text-price-lg font-bold tabular-nums"
              >
                {kwdParts(selected.priceFils, locale).map((part, i) => (
                  <span
                    key={i}
                    className={
                      part.currency ? 'text-caption font-normal' : undefined
                    }
                  >
                    {part.text}
                  </span>
                ))}
              </bdi>
            </dd>
            <dd
              data-testid="stock"
              className={`mt-1 text-caption ${selected.available ? 'text-success' : 'text-subtle'}`}
            >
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
            <label className="text-sm">
              <span className="block">{t('cart.quantity')}</span>
              <select
                value={quantity}
                onChange={(e) => setQuantity(Number(e.target.value))}
                className="h-12 rounded-sm border border-field bg-surface px-2 text-base"
              >
                {Array.from({ length: 10 }, (_, i) => i + 1).map((q) => (
                  <option key={q} value={q}>
                    {q}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="submit"
              disabled={busy}
              aria-busy={busy}
              className="flex h-12 min-w-40 items-center justify-center gap-2 rounded-md bg-reef px-6 font-semibold text-surface transition-colors duration-150 hover:bg-reef-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-reef enabled:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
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
        <p
          aria-live="polite"
          data-testid="notice"
          className={`mt-2 flex min-h-6 items-center gap-1 text-caption ${notice === 'cart.added' ? 'text-success' : 'text-coral'}`}
        >
          {notice !== null && (
            <>
              <span aria-hidden="true" data-testid="notice-icon">
                {notice === 'cart.added' ? '✓' : '⚠'}
              </span>
              {t(notice)}
            </>
          )}
        </p>
        <p className="mt-6">
          <Link
            to="/"
            className="inline-flex min-h-11 items-center rounded-md border border-reef bg-surface px-4 text-reef focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-reef"
          >
            {t('product.back')}
          </Link>
        </p>
      </div>
    </article>
  );
}
