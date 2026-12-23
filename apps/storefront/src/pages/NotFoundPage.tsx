import { PageHeading } from '../Heading';
import { useLocale } from '../i18n/locale';
import { Link } from '../router';
import { PRIMARY } from '../ui';

export function NotFoundPage() {
  const { t } = useLocale();
  return (
    <div className="mx-auto flex max-w-md flex-col items-center py-10 text-center sm:py-20">
      <span
        aria-hidden="true"
        className="mb-6 flex size-16 items-center justify-center rounded-full bg-gold-50 text-gold-700"
      >
        <svg
          viewBox="0 0 24 24"
          className="size-8"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="m15.5 8.5-2 5-5 2 2-5z" />
        </svg>
      </span>
      <PageHeading>{t('notFound.title')}</PageHeading>
      <p className="mt-3 text-subtle">{t('notFound.body')}</p>
      <p className="mt-8">
        <Link
          to="/"
          className={`${PRIMARY} px-8 hover:bg-gold-700 active:scale-[0.98]`}
        >
          {t('notFound.home')}
        </Link>
      </p>
    </div>
  );
}
