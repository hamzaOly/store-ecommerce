import { useState, type FormEvent } from 'react';
import { api, SORTS, type Category, type ListQuery, type Sort } from '../api';
import { PageHeading } from '../Heading';
import { useLocale } from '../i18n/locale';
import type { MessageKey } from '../i18n/messages';
import { formatKwd } from '../i18n/money';
import { Link, listHref, useRouter } from '../router';
import { useLoad } from '../useLoad';

function categoryName(c: { nameAr: string; nameEn: string }, locale: string) {
  return locale === 'ar' ? c.nameAr : c.nameEn;
}

function ordered(
  categories: Category[],
): { category: Category; depth: number }[] {
  const children = new Map<string | null, Category[]>();
  for (const c of categories) {
    const list = children.get(c.parentSlug) ?? [];
    list.push(c);
    children.set(c.parentSlug, list);
  }
  const out: { category: Category; depth: number }[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const c of children.get(parent) ?? []) {
      out.push({ category: c, depth });
      walk(c.slug, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

function Categories({ query }: { query: ListQuery }) {
  const { locale, t } = useLocale();
  const { navigate } = useRouter();
  const { state } = useLoad((signal) => api.categories(signal), 'categories');
  const list = state.status === 'ready' ? ordered(state.data) : [];
  const picker = (
    <div className="flex min-h-11 items-center gap-2 text-sm md:hidden">
      <label htmlFor="category-picker" className="font-semibold">
        {t('catalog.categories')}
      </label>
      <select
        id="category-picker"
        value={query.category ?? ''}
        disabled={state.status !== 'ready'}
        onChange={(e) =>
          navigate(
            listHref({
              ...query,
              category: e.target.value === '' ? undefined : e.target.value,
              page: 1,
            }),
          )
        }
        className="min-h-11 min-w-0 flex-1 rounded border border-line bg-surface px-2"
      >
        <option value="">{t('catalog.all')}</option>
        {list.map(({ category, depth }) => (
          <option key={category.slug} value={category.slug}>
            {`${'— '.repeat(depth)}${categoryName(category, locale)}`}
          </option>
        ))}
      </select>
    </div>
  );
  if (list.length === 0) {
    return picker;
  }
  const linkClass =
    'block rounded px-2 py-1 hover:bg-muted focus-visible:outline-2 focus-visible:outline-accent';
  return (
    <>
      {picker}
      <nav
        aria-label={t('catalog.categories')}
        className="hidden text-sm md:block"
      >
        <h2 className="mb-2 font-semibold">{t('catalog.categories')}</h2>
        <ul>
          <li>
            <Link
              to={listHref({ ...query, category: undefined, page: 1 })}
              className={linkClass}
              aria-current={query.category === undefined ? 'page' : undefined}
            >
              {t('catalog.all')}
            </Link>
          </li>
          {list.map(({ category, depth }) => (
            <li
              key={category.slug}
              style={{ paddingInlineStart: `${depth}rem` }}
            >
              <Link
                to={listHref({ ...query, category: category.slug, page: 1 })}
                className={linkClass}
                aria-current={
                  query.category === category.slug ? 'page' : undefined
                }
              >
                {categoryName(category, locale)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}

function SearchForm({ query }: { query: ListQuery }) {
  const { t } = useLocale();
  const { navigate } = useRouter();
  const [text, setText] = useState(query.q ?? '');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const q = text.trim();
    navigate(listHref({ ...query, q: q === '' ? undefined : q, page: 1 }));
  };
  return (
    <search>
      <form onSubmit={submit} className="flex gap-2">
        <label htmlFor="search" className="sr-only">
          {t('catalog.searchLabel')}
        </label>
        <input
          id="search"
          type="search"
          maxLength={64}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t('catalog.searchLabel')}
          className="min-h-11 flex-1 rounded border border-line px-3"
        />
        <button
          type="submit"
          className="min-h-11 rounded bg-accent px-4 text-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {t('catalog.searchButton')}
        </button>
      </form>
    </search>
  );
}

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
    <div className="grid gap-6 md:grid-cols-[14rem_1fr]">
      <aside>
        <Categories query={query} />
      </aside>
      <section aria-labelledby="results-title" className="min-w-0">
        <p className="mb-4 text-sm text-subtle">{t('home.market')}</p>
        <SearchForm key={query.q ?? ''} query={query} />
        <div className="mt-6 flex flex-wrap items-end justify-between gap-3">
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
              className="min-h-11 rounded border border-line bg-surface px-2"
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
          <div
            role="alert"
            className="mt-6 rounded border border-line bg-muted p-4"
          >
            <p>{t('catalog.error')}</p>
            <button
              type="button"
              onClick={retry}
              className="mt-2 min-h-11 rounded border border-line px-3"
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
            <ul className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-3">
              {state.data.items.map((item) => (
                <li key={item.slug}>
                  <Link
                    to={`/p/${item.slug}`}
                    className="block rounded border border-line p-3 hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    <div
                      aria-hidden="true"
                      className="mb-3 aspect-square rounded bg-muted"
                    />
                    <span className="block font-semibold">
                      {locale === 'ar' ? item.nameAr : item.nameEn}
                    </span>
                    <span className="mt-1 block text-sm">
                      {t('catalog.from', {
                        price: formatKwd(item.priceFils, locale),
                      })}
                    </span>
                    {!item.available && (
                      <span className="mt-1 block text-sm text-subtle">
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
  const linkClass =
    'min-h-11 rounded border border-line px-3 py-2 focus-visible:outline-2 focus-visible:outline-accent';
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
