import { PageHeading } from '../Heading';
import { useLocale } from '../i18n/locale';
import { Link } from '../router';

export function CheckoutPage() {
  const { t } = useLocale();
  return (
    <div>
      <PageHeading>{t('checkout.title')}</PageHeading>
      <p className="mt-3">{t('checkout.soon')}</p>
      <p className="mt-6">
        <Link to="/cart" className="underline">
          {t('cart.title')}
        </Link>
      </p>
    </div>
  );
}
