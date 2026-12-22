import { PageHeading } from '../Heading';
import { useLocale } from '../i18n/locale';
import { Link } from '../router';
import { SECONDARY } from '../ui';

export function NotFoundPage() {
  const { t } = useLocale();
  return (
    <div className="max-w-md py-6 sm:py-12">
      <PageHeading>{t('notFound.title')}</PageHeading>
      <p className="mt-3 text-subtle">{t('notFound.body')}</p>
      <p className="mt-6">
        <Link to="/" className={SECONDARY}>
          {t('notFound.home')}
        </Link>
      </p>
    </div>
  );
}
