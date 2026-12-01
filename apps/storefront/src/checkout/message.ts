import type { CartLine } from '../api';
import type { Locale } from '../i18n/messages';
import { formatKwd } from '../i18n/money';

export type Method = 'PICKUP' | 'DELIVERY';

export const MESSAGE_ITEMS = 5;

export const FEE_NOTICE_VERSION = 'draft-2026-12-01';

export const DRAFT = {
  ar: {
    greeting: 'مرحباً، أود إتمام طلبي.',
    reference: 'رقم الطلب: {ref}',
    items: 'المنتجات:',
    more: 'و{count} منتجات أخرى',
    total: 'مجموع المنتجات: {total}',
    pickup: 'طريقة الاستلام: استلام من المكتب',
    delivery: 'طريقة الاستلام: توصيل',
    fee: 'رسوم التوصيل رمزية تدفعها لشركة التوصيل عند الاستلام، ولا تدخل في مبلغ التحويل.',
  },
  en: {
    greeting: 'Hello, I would like to complete my order.',
    reference: 'Order reference: {ref}',
    items: 'Items:',
    more: 'and {count} more',
    total: 'Products total: {total}',
    pickup: 'Fulfilment: office pickup',
    delivery: 'Fulfilment: delivery',
    fee: 'Delivery carries a symbolic fee that you pay to the delivery company on receipt; it is not part of the transfer amount.',
  },
} as const;

function fill(text: string, vars: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (m, k: string) =>
    k in vars ? String(vars[k]) : m,
  );
}

function itemLabel(line: CartLine, locale: Locale): string {
  const name = locale === 'ar' ? line.nameAr : line.nameEn;
  const extra = Object.values(line.attributes)
    .filter((v) => typeof v === 'string' || typeof v === 'number')
    .map(String)
    .join(' · ');
  return extra === '' ? name : `${name} (${extra})`;
}

export function financeMessage(input: {
  locale: Locale;
  reference: string;
  lines: CartLine[];
  totalFils: number;
  method: Method;
}): string {
  const d = DRAFT[input.locale];
  const sellable = input.lines.filter((l) => l.purchasable);
  const shown = sellable.slice(0, MESSAGE_ITEMS);
  const rest = sellable.length - shown.length;
  const parts = [
    d.greeting,
    fill(d.reference, { ref: input.reference }),
    d.items,
    ...shown.map((l) => `- ${itemLabel(l, input.locale)} × ${l.quantity}`),
    ...(rest > 0 ? [`- ${fill(d.more, { count: rest })}`] : []),
    fill(d.total, { total: formatKwd(input.totalFils, input.locale) }),
    input.method === 'PICKUP' ? d.pickup : d.delivery,
    ...(input.method === 'DELIVERY' ? [d.fee] : []),
  ];
  return parts.join('\n');
}

const NUMBER = /^\+[1-9][0-9]{7,14}$/;

export function whatsappHref(number: string, text: string): string | null {
  if (!NUMBER.test(number)) {
    return null;
  }
  return `https://wa.me/${number.slice(1)}?text=${encodeURIComponent(text)}`;
}
