import { formatKwd } from '../../i18n/money';
import { useStaffLocale } from './locale';

export function useMoney(): (fils: number) => string {
  const { locale } = useStaffLocale();
  return (fils) => formatKwd(fils, locale);
}
