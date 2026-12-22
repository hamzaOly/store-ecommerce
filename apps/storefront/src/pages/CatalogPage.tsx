import { api, imageUrl, SORTS, type ListQuery, type Sort } from '../api';
import { PageHeading } from '../Heading';
import { useLocale } from '../i18n/locale';
import type { MessageKey } from '../i18n/messages';
import { Price } from '../Price';
import { Link, listHref, useRouter } from '../router';
import { ALERT, SECONDARY } from '../ui';
import { useLoad } from '../useLoad';

export function CatalogPage({ query }: { query: ListQuery }) {
  const { locale, t } = useLocale();
  const { navigate } = useRouter();
  const key = listHref(query);
  const { state, retry } = useLoad(
    (signal) => api.products(query, signal),
    key,
  );
  const title =
    query.q !== undefined
      ? t('catalog.searchResults', { q: query.q })
      : t('catalog.all');

  return (
    <div>
      <section aria-labelledby="results-title" className="min-w-0">
        <p className="text-sm text-subtle">{t('home.market')}</p>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
          <div id="results-title">
            <PageHeading>{title}</PageHeading>
          </div>
          <div className="flex items-center gap-2 text-sm">
            <label htmlFor="sort">{t('catalog.sortLabel')}</label>
            <select
              id="sort"
              value={query.sort}
              onChange={(e) =>
                navigate(
                  listHref({ ...query, sort: e.target.value as Sort, page: 1 }),
                )
              }
              className="min-h-11 rounded-full border border-field bg-surface px-3"
            >
              {SORTS.map((s) => (
                <option key={s} value={s}>
                  {t(`catalog.sort.${s}` as MessageKey)}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div aria-live="polite" className="mt-2 text-sm text-subtle">
          {state.status === 'ready' &&
            t('catalog.count', { count: state.data.total })}
          {state.status === 'loading' && t('catalog.loading')}
        </div>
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
        {state.status === 'ready' && state.data.items.length === 0 && (
          <p className="mt-6">{t('catalog.empty')}</p>
        )}
        {state.status === 'ready' && state.data.items.length > 0 && (
          <>
            <ul className="mt-6 grid grid-cols-2 gap-x-2 gap-y-6 sm:grid-cols-3 sm:gap-x-3 lg:grid-cols-4 lg:gap-x-4 lg:gap-y-8">
              {state.data.items.map((item) => (
                <li key={item.slug}>
                  <Link
                    to={`/p/${item.slug}`}
                    className="group block h-full rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-reef"
                  >
                    <div
                      aria-hidden="true"
                      data-testid="image"
                      className={`relative mb-2 aspect-square overflow-hidden rounded-lg border border-line transition-colors duration-150 group-hover:border-reef ${item.imageId === null ? 'bg-muted' : 'bg-surface'} ${item.available ? '' : 'opacity-50'}`}
                    >
                      {item.imageId !== null && (
                        <img
                          src={imageUrl(item.slug, item.imageId)}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          className="absolute inset-0 size-full object-contain"
                        />
                      )}
                    </div>
                    <span className="line-clamp-2 block min-h-[2lh] text-title-sm font-semibold">
                      {locale === 'ar' ? item.nameAr : item.nameEn}
                    </span>
                    <span className="mt-1 block text-caption text-subtle">
                      {t('catalog.fromLabel')}
                    </span>
                    <Price
                      fils={item.priceFils}
                      className="block text-price font-bold"
                    />
                    {!item.available && (
                      <span className="block text-caption text-subtle">
                        {t('catalog.unavailable')}
                      </span>
                    )}
                  </Link>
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
  const linkClass = SECONDARY;
  return (
    <nav
      aria-label={t('catalog.pages')}
      className="mt-6 flex items-center gap-3 text-sm"
    >
      {query.page > 1 ? (
        <Link
          to={listHref({ ...query, page: query.page - 1 })}
          className={linkClass}
        >
          {t('catalog.previous')}
        </Link>
      ) : null}
      <span>{t('catalog.pageOf', { page: query.page, pages })}</span>
      {query.page < pages ? (
        <Link
          to={listHref({ ...query, page: query.page + 1 })}
          className={linkClass}
        >
          {t('catalog.next')}
        </Link>
      ) : null}
    </nav>
  );
}
