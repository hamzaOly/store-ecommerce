import { useState } from 'react';
import {
  api,
  cartApi,
  imageUrl,
  SORTS,
  type ListQuery,
  type ProductCard,
  type Sort,
} from '../api';
import { CategoryTiles } from '../CategoryTiles';
import { PageHeading } from '../Heading';
import { useLocale } from '../i18n/locale';
import type { MessageKey } from '../i18n/messages';
import { Price } from '../Price';
import { Notice } from '../Notice';
import { Link, listHref, useRouter } from '../router';
import { useStore } from '../store';
import { ALERT, SECONDARY } from '../ui';
import { useLoad } from '../useLoad';
import { cartError } from './CartPage';

const GRID =
  'grid grid-cols-2 gap-x-2 gap-y-2 sm:grid-cols-3 sm:gap-x-3 lg:grid-cols-4 lg:gap-x-4 lg:gap-y-3';

export function CatalogPage({ query }: { query: ListQuery }) {
  const { locale, t } = useLocale();
  const { navigate } = useRouter();
  const { currency } = useStore();
  const key = `${currency}:${listHref(query)}`;
  const { state, retry } = useLoad(
    (signal) => api.products(query, currency, signal),
    key,
  );
  const title =
    query.q !== undefined
      ? t('catalog.searchResults', { q: query.q })
      : t('catalog.all');

  return (
    <div>
      <section aria-labelledby="results-title" className="min-w-0">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-4">
          <div>
            <div id="results-title">
              <PageHeading>{title}</PageHeading>
            </div>
            <div aria-live="polite" className="mt-1 text-sm text-subtle">
              {state.status === 'ready' &&
                t('catalog.count', { count: state.data.total })}
              {state.status === 'loading' && t('catalog.loading')}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <label
              htmlFor="sort"
              className="text-caption font-semibold text-subtle"
            >
              {t('catalog.sortLabel')}
            </label>
            <span className="relative">
              <select
                id="sort"
                value={query.sort}
                onChange={(e) =>
                  navigate(
                    listHref({
                      ...query,
                      sort: e.target.value as Sort,
                      page: 1,
                    }),
                  )
                }
                className="h-11 cursor-pointer appearance-none rounded-full border border-field bg-surface ps-4 pe-10 text-sm font-semibold text-ink"
              >
                {SORTS.map((s) => (
                  <option key={s} value={s}>
                    {t(`catalog.sort.${s}` as MessageKey)}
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
          </div>
        </div>
        {query.q === undefined &&
          query.category === undefined &&
          query.page === 1 && <CategoryTiles />}
        {state.status === 'error' && (
          <div role="alert" className={`mt-6 ${ALERT}`}>
            <p>{t('catalog.error')}</p>
            <button
              type="button"
              onClick={retry}
              className={`mt-2 ${SECONDARY}`}
            >
              {t('catalog.retry')}
            </button>
          </div>
        )}
        {state.status === 'loading' && (
          <ul aria-hidden="true" className={`mt-6 ${GRID}`}>
            {Array.from({ length: 8 }, (_, i) => (
              <li key={i}>
                <div className="aspect-square rounded-lg bg-muted motion-safe:animate-pulse" />
                <div className="mt-2 h-4 w-3/4 rounded-sm bg-muted" />
                <div className="mt-2 h-5 w-1/3 rounded-sm bg-muted" />
              </li>
            ))}
          </ul>
        )}
        {state.status === 'ready' && state.data.items.length === 0 && (
          <p className="mt-6 flex items-center gap-3 rounded-lg border border-line p-6">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="size-6 shrink-0 text-subtle"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            >
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            {t('catalog.empty')}
          </p>
        )}
        {state.status === 'ready' && state.data.items.length > 0 && (
          <>
            <ul data-testid="products" className={`mt-6 ${GRID}`}>
              {state.data.items.map((item) => (
                <li key={item.slug} className="flex flex-col">
                  <Link
                    to={`/p/${item.slug}`}
                    className="group flex flex-1 flex-col rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink"
                  >
                    <div
                      aria-hidden="true"
                      data-testid="image"
                      className={`relative mb-3 aspect-square overflow-hidden rounded-lg border border-line transition-colors duration-150 group-hover:border-gold ${item.imageId === null ? 'bg-muted' : 'bg-surface'} ${item.available ? '' : 'opacity-50'}`}
                    >
                      {item.imageId === null && (
                        <svg
                          viewBox="0 0 24 24"
                          className="absolute inset-0 m-auto size-10 text-line lg:size-12"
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
                      {item.imageId !== null && (
                        <img
                          src={imageUrl(item.slug, item.imageId)}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          className="absolute inset-0 size-full object-contain transition-transform duration-150 ease-out group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
                        />
                      )}
                    </div>
                    <span
                      id={`name-${item.slug}`}
                      className="line-clamp-2 text-title-sm font-semibold sm:text-body"
                    >
                      {locale === 'ar' ? item.nameAr : item.nameEn}
                    </span>
                    <span className="mt-auto flex flex-wrap items-baseline gap-x-1 pt-1">
                      <span className="text-caption text-subtle">
                        {t('catalog.fromLabel')}
                      </span>
                      <Price
                        fils={item.priceFils}
                        currency={state.data.currency}
                        className="text-price font-bold"
                      />
                    </span>
                    {!item.available && (
                      <span className="mt-2 inline-flex h-5 items-center self-start rounded-sm bg-muted px-2 text-pill font-bold text-subtle">
                        {t('catalog.unavailable')}
                      </span>
                    )}
                  </Link>
                  <CardAction item={item} />
                </li>
              ))}
            </ul>
            <Pagination
              query={query}
              total={state.data.total}
              pageSize={state.data.pageSize}
            />
          </>
        )}
      </section>
    </div>
  );
}

const ACTION = `${SECONDARY} mt-3 w-full gap-2 px-3 text-sm`;

function CardAction({ item }: { item: ProductCard }) {
  const { t } = useLocale();
  const { cart, setCart, currency } = useStore();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const variantId = item.singleVariantId;
  if (!item.available) {
    return null;
  }
  if (!variantId) {
    return (
      <>
        <Link
          to={`/p/${item.slug}`}
          aria-describedby={`name-${item.slug}`}
          className={ACTION}
        >
          {t('product.options')}
        </Link>
        <Notice message={null} />
      </>
    );
  }
  return (
    <>
      <button
        type="button"
        disabled={busy}
        aria-busy={busy}
        aria-describedby={`name-${item.slug}`}
        className={ACTION}
        onClick={() => {
          const inCart =
            cart?.lines.find((l) => l.variantId === variantId)?.quantity ?? 0;
          setBusy(true);
          setNotice(null);
          cartApi
            .set(variantId, Math.min(10, inCart + 1), currency)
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
        {busy && (
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="size-4 animate-spin motion-reduce:animate-none"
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
      <Notice message={notice} />
    </>
  );
}

function Pagination({
  query,
  total,
  pageSize,
}: {
  query: ListQuery;
  total: number;
  pageSize: number;
}) {
  const { t } = useLocale();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) {
    return null;
  }
  const linkClass = `${SECONDARY} gap-1`;
  return (
    <nav
      aria-label={t('catalog.pages')}
      className="mt-10 flex flex-wrap items-center justify-center gap-3 border-t border-line pt-6 text-sm"
    >
      {query.page > 1 ? (
        <Link
          to={listHref({ ...query, page: query.page - 1 })}
          className={linkClass}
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
          {t('catalog.previous')}
        </Link>
      ) : null}
      <span className="text-subtle tabular-nums">
        {t('catalog.pageOf', { page: query.page, pages })}
      </span>
      {query.page < pages ? (
        <Link
          to={listHref({ ...query, page: query.page + 1 })}
          className={linkClass}
        >
          {t('catalog.next')}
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
            <path d="m9 6 6 6-6 6" />
          </svg>
        </Link>
      ) : null}
    </nav>
  );
}
