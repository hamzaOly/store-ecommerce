import { PageHeading } from '../Heading';
import { useLocale } from '../i18n/locale';
import { Link } from '../router';

export function NotFoundPage() {
  const { t } = useLocale();
  return (
    <div>
      <PageHeading>{t('notFound.title')}</PageHeading>
      <p className="mt-3">{t('notFound.body')}</p>
      <p className="mt-6">
        <Link to="/" className="underline">
          {t('notFound.home')}
        </Link>
      </p>
    </div>
  );
}
