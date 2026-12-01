import { useState } from 'react';
import { api, cartApi, type Variant } from '../api';
import { PageHeading } from '../Heading';
import { useLocale } from '../i18n/locale';
import { formatKwd } from '../i18n/money';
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
      <div aria-hidden="true" className="aspect-square rounded bg-muted" />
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
                  className="flex min-h-11 cursor-pointer items-center gap-2 rounded border border-line px-3 has-[:checked]:border-accent"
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
            <dd className="text-xl font-semibold" aria-live="polite">
              {formatKwd(selected.priceFils, locale)}
            </dd>
            <dd className="mt-1 text-sm">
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
                className="min-h-11 rounded border border-line bg-surface px-2"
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
              className="min-h-11 rounded bg-accent px-4 text-surface disabled:opacity-50"
            >
              {t('product.add')}
            </button>
          </form>
        )}
        <p aria-live="polite" className="mt-2 min-h-6 text-sm">
          {notice !== null && t(notice)}
        </p>
        <p className="mt-6">
          <Link to="/" className="underline">
            {t('product.back')}
          </Link>
        </p>
      </div>
    </article>
  );
}
