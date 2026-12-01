export const LOCALES = ['ar', 'en'] as const;
export type Locale = (typeof LOCALES)[number];

const ar = {
  'app.name': 'المتجر',
  'app.skip': 'انتقل إلى المحتوى',
  'nav.language': 'English',
  'nav.languageLabel': 'تغيير اللغة إلى الإنجليزية',
  'home.notice': 'هذه نسخة تجريبية للتطوير. لا يمكن إتمام أي طلب أو دفع بعد.',
  'home.market':
    'التوصيل والاستلام داخل الكويت فقط، والأسعار بالدينار الكويتي.',
  'catalog.all': 'كل المنتجات',
  'catalog.categories': 'الأصناف',
  'catalog.searchLabel': 'ابحث عن منتج',
  'catalog.searchButton': 'بحث',
  'catalog.searchResults': 'نتائج البحث عن «{q}»',
  'catalog.sortLabel': 'الترتيب',
  'catalog.sort.newest': 'الأحدث',
  'catalog.sort.price_asc': 'السعر: من الأقل',
  'catalog.sort.price_desc': 'السعر: من الأعلى',
  'catalog.count': '{count} منتج',
  'catalog.empty': 'لا توجد منتجات مطابقة.',
  'catalog.loading': 'جارٍ التحميل…',
  'catalog.error': 'تعذّر تحميل المنتجات.',
  'catalog.retry': 'أعد المحاولة',
  'catalog.from': 'ابتداءً من {price}',
  'catalog.unavailable': 'غير متوفر',
  'catalog.available': 'متوفر',
  'catalog.pages': 'الصفحات',
  'catalog.previous': 'السابق',
  'catalog.next': 'التالي',
  'catalog.pageOf': 'صفحة {page} من {pages}',
  'product.back': 'العودة إلى المنتجات',
  'product.options': 'الخيارات',
  'product.price': 'السعر',
  'product.loadError': 'تعذّر تحميل المنتج.',
  'notFound.title': 'الصفحة غير موجودة',
  'notFound.body': 'لم نجد ما تبحث عنه.',
  'notFound.home': 'العودة إلى الصفحة الرئيسية',
} as const;

export type MessageKey = keyof typeof ar;

const en: Record<MessageKey, string> = {
  'app.name': 'Store',
  'app.skip': 'Skip to content',
  'nav.language': 'العربية',
  'nav.languageLabel': 'Switch language to Arabic',
  'home.notice':
    'This is a development preview. No order or payment can be completed yet.',
  'home.market':
    'Delivery and pickup within Kuwait only, with prices in Kuwaiti dinars.',
  'catalog.all': 'All products',
  'catalog.categories': 'Categories',
  'catalog.searchLabel': 'Search for a product',
  'catalog.searchButton': 'Search',
  'catalog.searchResults': 'Results for “{q}”',
  'catalog.sortLabel': 'Sort by',
  'catalog.sort.newest': 'Newest',
  'catalog.sort.price_asc': 'Price: low to high',
  'catalog.sort.price_desc': 'Price: high to low',
  'catalog.count': '{count} products',
  'catalog.empty': 'No matching products.',
  'catalog.loading': 'Loading…',
  'catalog.error': 'The products could not be loaded.',
  'catalog.retry': 'Try again',
  'catalog.from': 'From {price}',
  'catalog.unavailable': 'Unavailable',
  'catalog.available': 'Available',
  'catalog.pages': 'Pages',
  'catalog.previous': 'Previous',
  'catalog.next': 'Next',
  'catalog.pageOf': 'Page {page} of {pages}',
  'product.back': 'Back to products',
  'product.options': 'Options',
  'product.price': 'Price',
  'product.loadError': 'The product could not be loaded.',
  'notFound.title': 'Page not found',
  'notFound.body': 'We could not find what you were looking for.',
  'notFound.home': 'Back to the home page',
};

export const MESSAGES: Record<Locale, Record<MessageKey, string>> = { ar, en };

export const DIRECTION: Record<Locale, 'rtl' | 'ltr'> = {
  ar: 'rtl',
  en: 'ltr',
};

export function interpolate(
  text: string,
  vars: Record<string, string | number> = {},
): string {
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}
