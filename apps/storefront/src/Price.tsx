import { useLocale } from './i18n/locale';
import { kwdParts } from './i18n/money';

export function Price({
  fils,
  className,
}: {
  fils: number;
  className: string;
}) {
  const { locale } = useLocale();
  return (
    <bdi data-testid="price" className={`${className} tabular-nums`}>
      {kwdParts(fils, locale).map((part, i) => (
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
