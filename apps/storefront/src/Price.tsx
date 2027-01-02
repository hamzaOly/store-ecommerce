import { useLocale } from './i18n/locale';
import { moneyParts, type Currency } from './i18n/money';

export function Price({
  fils,
  currency,
  className,
}: {
  fils: number;
  currency: Currency;
  className: string;
}) {
  const { locale } = useLocale();
  return (
    <bdi data-testid="price" className={`${className} tabular-nums`}>
      {moneyParts(fils, currency, locale).map((part, i) => (
        <span
          key={i}
          className={part.currency ? 'text-caption font-normal' : undefined}
        >
          {part.text}
        </span>
      ))}
    </bdi>
  );
}
