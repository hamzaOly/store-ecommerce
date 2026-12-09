import { useRef, type FormEvent } from 'react';
import { staffApi, StaffApiError, type Variant } from './api';
import { field } from './form';
import { stockProblem } from './stock-problem';
import { useStaffLocale } from './i18n/locale';
import { useGuarded } from './useGuarded';
import { useStaffLoad } from './useStaffLoad';

const DELTA = /^-?\d{1,7}$/;

export function StockLine({
  variant,
  onNotice,
}: {
  variant: Variant;
  onNotice: (message: string) => void;
}) {
  const { t } = useStaffLocale();
  const stock = useStaffLoad(
    (signal) => staffApi.balances(variant.id, signal),
    `stock:${variant.id}`,
  );
  const attempt = useRef<{ delta: number; key: string } | null>(null);
  const guarded = useGuarded(onNotice);
  const rows = stock.state.status === 'ready' ? stock.state.data.items : [];
  const onHand = rows.reduce((sum, r) => sum + r.onHand, 0);
  const reserved = rows.reduce((sum, r) => sum + r.reserved, 0);

  function adjust(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const raw = field(new FormData(form), 'delta').trim();
    if (!DELTA.test(raw) || Number(raw) === 0) {
      onNotice(t('stock.invalid'));
      return;
    }
    const delta = Number(raw);
    if (attempt.current === null || attempt.current.delta !== delta) {
      attempt.current = { delta, key: `adjust-${crypto.randomUUID()}` };
    }
    const { key } = attempt.current;
    void guarded.run(async () => {
      const locationId =
        rows[0]?.locationId ?? (await staffApi.locations())[0]?.id;
      if (locationId === undefined) {
        throw new StaffApiError(409, 'conflict', 'no_location');
      }
      await staffApi
        .moveStock({
          variantId: variant.id,
          locationId,
          reason: 'ADJUSTMENT',
          delta,
          operationKey: key,
        })
        .catch((error: unknown) => {
          throw stockProblem(error);
        });
      attempt.current = null;
      form.reset();
      stock.reload();
      onNotice(t('stock.saved'));
    });
  }

  if (variant.fulfillmentMode === 'DROPSHIPPING') {
    return <p>{t('stock.dropship')}</p>;
  }
  return (
    <>
      <p>
        {rows.length === 0
          ? t('stock.none')
          : t('stock.line', {
              onHand: String(onHand),
              reserved: String(reserved),
              available: String(onHand - reserved),
            })}
      </p>
      <form
        aria-label={t('stock.form', { sku: variant.sku })}
        onSubmit={adjust}
      >
        <label>
          {t('stock.change')}
          <input name="delta" inputMode="numeric" maxLength={8} />
        </label>
        <button type="submit">{t('stock.save')}</button>
      </form>
      {guarded.prompt}
    </>
  );
}
