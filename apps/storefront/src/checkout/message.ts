import type { CartLine } from '../api';
import type { Locale } from '../i18n/messages';
import { formatMoney, type Currency } from '../i18n/money';
import { countryName, HOME_COUNTRY } from './countries';

export type Method = 'PICKUP' | 'DELIVERY';

export const MESSAGE_ITEMS = 5;

export const FEE_NOTICE_VERSION = 'world-2026-12-29';

export const NAME_MAX = 60;

export const FINANCE_TEXT = {
  ar: {
    greeting: 'مرحباً، أود إتمام طلبي.',
    reference: 'رقم الطلب: {ref}',
    items: 'المنتجات:',
    more: 'و{count} منتجات أخرى',
    total: 'مجموع المنتجات: {total}',
    pickup: 'طريقة الاستلام: استلام من المكتب',
    delivery: 'طريقة الاستلام: توصيل إلى {country}',
    fee: 'يُضاف رسم توصيل رمزي تحدده شركة التوصيل وتحصّله منك عند الاستلام، وهو غير مشمول في مبلغ التحويل.',
    shipping:
      'السعر لا يشمل كلفة الشحن الدولي ولا الجمارك والضرائب في بلدك. نؤكد لك كلفة الشحن عبر واتساب قبل أن تدفع.',
    closing: 'أرجو تزويدي بتعليمات الدفع.',
    paid: 'دفعت قيمة المنتجات.',
  },
  en: {
    greeting: 'Hello, I would like to complete my order.',
    reference: 'Order reference: {ref}',
    items: 'Items:',
    more: 'and {count} more',
    total: 'Products total: {total}',
    pickup: 'Fulfilment: office pickup',
    delivery: 'Fulfilment: delivery to {country}',
    fee: 'A symbolic delivery fee, set by the delivery company, is collected by them on receipt. It is not included in the transfer amount.',
    shipping:
      'The price does not include international shipping, or customs and taxes in your country. We confirm the shipping cost on WhatsApp before you pay.',
    closing: 'Please send me the payment instructions.',
    paid: 'I have paid for the products.',
  },
} as const;

function fill(text: string, vars: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (m, k: string) =>
    k in vars ? String(vars[k]) : m,
  );
}

export function feeText(locale: Locale, country: string | null): string {
  const d = FINANCE_TEXT[locale];
  return country === null || country === HOME_COUNTRY ? d.fee : d.shipping;
}

function itemLabel(line: CartLine, locale: Locale): string {
  const name = locale === 'ar' ? line.nameAr : line.nameEn;
  const extra = Object.values(line.attributes)
    .filter((v) => typeof v === 'string' || typeof v === 'number')
    .map(String)
    .join(' · ');
  const label = extra === '' ? name : `${name} (${extra})`;
  return label.length > NAME_MAX ? `${label.slice(0, NAME_MAX - 1)}…` : label;
}

export function financeMessage(input: {
  locale: Locale;
  reference: string;
  lines: CartLine[];
  totalFils: number;
  currency: Currency;
  method: Method;
  country: string | null;
  paid?: boolean;
}): string {
  const d = FINANCE_TEXT[input.locale];
  const sellable = input.lines.filter((l) => l.purchasable);
  const shown = sellable.slice(0, MESSAGE_ITEMS);
  const rest = sellable.length - shown.length;
  const parts = [
    d.greeting,
    fill(d.reference, { ref: input.reference }),
    d.items,
    ...shown.map((l) => `- ${itemLabel(l, input.locale)} × ${l.quantity}`),
    ...(rest > 0 ? [`- ${fill(d.more, { count: rest })}`] : []),
    fill(d.total, {
      total: formatMoney(input.totalFils, input.currency, input.locale),
    }),
    input.method === 'PICKUP'
      ? d.pickup
      : fill(d.delivery, {
          country: countryName(input.country ?? HOME_COUNTRY, input.locale),
        }),
    ...(input.method === 'DELIVERY'
      ? [feeText(input.locale, input.country)]
      : []),
    input.paid === true ? d.paid : d.closing,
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
