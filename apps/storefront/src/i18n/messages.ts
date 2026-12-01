export const LOCALES = ['ar', 'en'] as const;
export type Locale = (typeof LOCALES)[number];

const ar = {
  'app.name': 'المتجر',
  'app.skip': 'انتقل إلى المحتوى',
  'nav.language': 'English',
  'nav.languageLabel': 'تغيير اللغة إلى الإنجليزية',
  'home.greeting': 'أهلاً بك في المتجر',
  'home.notice': 'هذه نسخة تجريبية للتطوير. لا يمكن إتمام أي طلب أو دفع بعد.',
  'home.market':
    'التوصيل والاستلام داخل الكويت فقط، والأسعار بالدينار الكويتي.',
} as const;

export type MessageKey = keyof typeof ar;

const en: Record<MessageKey, string> = {
  'app.name': 'Store',
  'app.skip': 'Skip to content',
  'nav.language': 'العربية',
  'nav.languageLabel': 'Switch language to Arabic',
  'home.greeting': 'Welcome to the store',
  'home.notice':
    'This is a development preview. No order or payment can be completed yet.',
  'home.market':
    'Delivery and pickup within Kuwait only, with prices in Kuwaiti dinars.',
};

export const MESSAGES: Record<Locale, Record<MessageKey, string>> = { ar, en };

export const DIRECTION: Record<Locale, 'rtl' | 'ltr'> = {
  ar: 'rtl',
  en: 'ltr',
};
