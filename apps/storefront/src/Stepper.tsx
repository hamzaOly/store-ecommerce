import { useLocale } from './i18n/locale';

export const MAX_QUANTITY = 10;

export function Stepper({
  name,
  quantity,
  busy,
  onChange,
}: {
  name: string;
  quantity: number;
  busy: boolean;
  onChange: (next: number) => void;
}) {
  const { t } = useLocale();
  const button =
    'flex size-11 items-center justify-center text-ink enabled:hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-40';
  const icon = {
    'aria-hidden': true,
    viewBox: '0 0 24 24',
    className: 'size-5',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round',
  } as const;
  return (
    <fieldset className="inline-flex min-w-0 items-center overflow-hidden rounded-full border border-field">
      <legend className="sr-only">{t('cart.quantityOf', { name })}</legend>
      <button
        type="button"
        aria-label={t('cart.decrease', { name })}
        disabled={busy || quantity <= 1}
        onClick={() => onChange(quantity - 1)}
        className={button}
      >
        <svg {...icon}>
          <path d="M6 12h12" />
        </svg>
      </button>
      <output className="min-w-8 text-center font-semibold tabular-nums">
        {quantity}
      </output>
      <button
        type="button"
        aria-label={t('cart.increase', { name })}
        disabled={busy || quantity >= MAX_QUANTITY}
        onClick={() => onChange(quantity + 1)}
        className={button}
      >
        <svg {...icon}>
          <path d="M12 6v12M6 12h12" />
        </svg>
      </button>
    </fieldset>
  );
}
