import { api, imageUrl, type Category } from './api';
import { useLocale } from './i18n/locale';
import { Link, listHref } from './router';
import { useLoad } from './useLoad';

const ROW =
  '-mx-4 flex gap-4 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:-mx-6 sm:px-6 lg:mx-0 lg:justify-between lg:px-0 [&::-webkit-scrollbar]:hidden';
const DISC =
  'relative flex size-18 shrink-0 items-center justify-center overflow-hidden rounded-full border border-line bg-gold-50 lg:size-20';

export function CategoryTiles() {
  const { locale, t } = useLocale();
  const { state } = useLoad((signal) => api.categories(signal), 'categories');
  if (state.status === 'loading') {
    return (
      <ul aria-hidden="true" className={`mt-6 ${ROW}`}>
        {Array.from({ length: 6 }, (_, i) => (
          <li
            key={i}
            className="flex w-18 shrink-0 flex-col items-center lg:w-24"
          >
            <div
              className={`${DISC} border-transparent bg-muted motion-safe:animate-pulse`}
            />
            <div className="mt-2 h-4 w-14 rounded-sm bg-muted" />
          </li>
        ))}
      </ul>
    );
  }
  if (state.status === 'error') {
    return null;
  }
  const top = state.data.filter((c) => c.parentSlug === null);
  if (top.length === 0) {
    return null;
  }
  const name = (c: Category) => (locale === 'ar' ? c.nameAr : c.nameEn);
  return (
    <ul
      aria-label={t('catalog.categories')}
      data-testid="category-tiles"
      className={`mt-6 ${ROW}`}
    >
      {top.map((c) => (
        <li key={c.slug} className="w-18 shrink-0 lg:w-24">
          <Link
            to={listHref({ category: c.slug, sort: 'newest', page: 1 })}
            className="group flex flex-col items-center rounded-lg text-center focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink"
          >
            <span
              className={`${DISC} transition-colors duration-150 group-hover:border-gold`}
            >
              {c.coverSlug !== null && c.coverImageId !== null ? (
                <img
                  src={imageUrl(c.coverSlug, c.coverImageId)}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="absolute inset-0 size-full bg-surface object-cover"
                />
              ) : (
                <span
                  aria-hidden="true"
                  data-testid="tile-letter"
                  className="font-serif text-h1 font-bold text-gold-700 lg:text-wordmark"
                >
                  {Array.from(name(c))[0]}
                </span>
              )}
            </span>
            <span className="mt-2 line-clamp-2 text-caption font-semibold text-ink">
              {name(c)}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
