import { PageHeading } from '../Heading';
import { useLocale } from '../i18n/locale';
import { Link } from '../router';
import { PRIMARY, SECONDARY } from '../ui';

const SOURCE = 'https://github.com/hamzaOly/store-ecommerce/tree/global';

const TEXT = {
  ar: {
    notice: 'هذه نسخة عرض. تصفّح المنتجات وجرّب السلة، ولا توجد طلبات أو دفع.',
    title: 'هذه نسخة عرض',
    body: 'تصفّح المنتجات والسلة يعملان هنا. تسجيل الدخول والطلبات والدفع عبر PayPal تحتاج إلى الخادم، لذلك تعمل في النسخة الكاملة فقط.',
    source: 'شاهد الكود على GitHub',
    home: 'العودة إلى المنتجات',
  },
  en: {
    notice:
      'This is a showcase. Browse the products and try the cart. There are no orders or payments.',
    title: 'This is a showcase',
    body: 'Browsing and the cart work here. Sign-in, orders and PayPal need the server, so they work only in the full version.',
    source: 'See the code on GitHub',
    home: 'Back to products',
  },
} as const;

export function DemoNotice() {
  const { locale } = useLocale();
  return <>{TEXT[locale].notice}</>;
}

export function DemoPage() {
  const { locale } = useLocale();
  const text = TEXT[locale];
  return (
    <div className="mx-auto max-w-lg sm:mt-4">
      <PageHeading>{text.title}</PageHeading>
      <p className="mt-4 leading-7 text-subtle">{text.body}</p>
      <div className="mt-6 flex flex-wrap gap-3">
        <a href={SOURCE} className={PRIMARY}>
          {text.source}
        </a>
        <Link to="/" className={SECONDARY}>
          {text.home}
        </Link>
      </div>
    </div>
  );
}
