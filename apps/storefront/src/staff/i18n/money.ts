import { formatMoney, type Currency } from '../../i18n/money';
import { useStaffLocale } from './locale';

export function useMoney(): (minor: number, currency: Currency) => string {
  const { locale } = useStaffLocale();
  return (minor, currency) => formatMoney(minor, currency, locale);
}
