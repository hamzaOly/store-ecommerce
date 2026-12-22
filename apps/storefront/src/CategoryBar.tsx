import { api, type Category, type ListQuery } from './api';
import { useLocale } from './i18n/locale';
import { Link, listHref, useRouter } from './router';
import { useLoad } from './useLoad';

const FRESH: ListQuery = { sort: 'newest', page: 1 };

function linkClass(selected: boolean, size: string) {
  return `flex min-h-11 items-center whitespace-nowrap border-b-[3px] px-3 ${size} focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-reef ${
    selected
      ? 'border-lagoon font-bold text-ink'
      : 'border-transparent font-semibold text-subtle hover:text-ink'
  }`;
}

function chainTo(slug: string | undefined, list: Category[]): Category[] {
  const bySlug = new Map(list.map((c) => [c.slug, c]));
  const chain: Category[] = [];
  let at = slug === undefined ? undefined : bySlug.get(slug);
  while (at !== undefined && chain.length < list.length) {
    chain.unshift(at);
    at = at.parentSlug === null ? undefined : bySlug.get(at.parentSlug);
  }
  return chain;
}

export function CategoryBar() {
  const { locale, t } = useLocale();
  const { route } = useRouter();
  const { state } = useLoad((signal) => api.categories(signal), 'categories');
  const onList = route.name === 'list';
  const query = onList ? route.query : FRESH;
  const active = onList ? query.category : undefined;
  const list = state.status === 'ready' ? state.data : [];
  const chain = chainTo(active, list);
  const top = chain[0];
  const children =
    top === undefined ? [] : list.filter((c) => c.parentSlug === top.slug);
  const name = (c: Category) => (locale === 'ar' ? c.nameAr : c.nameEn);
  const href = (category: string | undefined) =>
    listHref({ ...query, category, page: 1 });
  const current = (slug: string | undefined, inPath: boolean) =>
    active === slug && onList ? 'page' : inPath ? 'true' : undefined;

  return (
    <nav
      aria-label={t('catalog.categories')}
      className="border-b border-line bg-surface"
    >
      <ul className="mx-auto flex max-w-7xl overflow-x-auto [scrollbar-width:none] px-4 sm:px-6 lg:flex-wrap lg:overflow-visible lg:px-8 [&::-webkit-scrollbar]:hidden">
        <li>
          <Link
            to={href(undefined)}
            aria-current={current(undefined, false)}
            className={linkClass(onList && active === undefined, 'text-sm')}
          >
            {t('catalog.all')}
          </Link>
        </li>
        {list
          .filter((c) => c.parentSlug === null)
          .map((c) => (
            <li key={c.slug}>
              <Link
                to={href(c.slug)}
                aria-current={
                  top?.slug === c.slug && children.length > 0
                    ? 'true'
                    : current(c.slug, top?.slug === c.slug)
                }
                className={linkClass(top?.slug === c.slug, 'text-sm')}
              >
                {name(c)}
              </Link>
            </li>
          ))}
      </ul>
      {top !== undefined && children.length > 0 && (
        <div data-testid="subcategories" className="border-t border-line">
          <ul className="mx-auto flex max-w-7xl overflow-x-auto [scrollbar-width:none] px-4 sm:px-6 lg:flex-wrap lg:overflow-visible lg:px-8 [&::-webkit-scrollbar]:hidden">
            <li>
              <Link
                to={href(top.slug)}
                aria-current={current(top.slug, false)}
                className={linkClass(active === top.slug, 'text-caption')}
              >
                {t('catalog.allIn', { name: name(top) })}
              </Link>
            </li>
            {children.map((c) => (
              <li key={c.slug}>
                <Link
                  to={href(c.slug)}
                  aria-current={current(c.slug, chain[1]?.slug === c.slug)}
                  className={linkClass(
                    chain[1]?.slug === c.slug,
                    'text-caption',
                  )}
                >
                  {name(c)}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </nav>
  );
}
