import { useState, type FormEvent } from 'react';
import { field } from './form';
import { staffApi, type Mode, type Variant } from './api';
import { parseAttributes, showAttributes } from './attributes';
import { useLabel } from './i18n/labels';
import { useStaffLocale } from './i18n/locale';
import { useMoney } from './i18n/money';
import { CURRENCIES, type Currency } from '../i18n/money';
import { parseMoney } from './money';
import { useGuarded } from './useGuarded';
import { StockLine } from './StockLine';
import { useStaffLoad } from './useStaffLoad';

const MODES: Mode[] = ['HYBRID', 'WAREHOUSE', 'DROPSHIPPING'];

export function VariantRow({
  variant,
  onChanged,
  onNotice,
}: {
  variant: Variant;
  onChanged: () => void;
  onNotice: (message: string) => void;
}) {
  const { t } = useStaffLocale();
  const label = useLabel();
  const money = useMoney();
  const prices = useStaffLoad(
    (signal) => staffApi.prices(variant.id, signal),
    `prices:${variant.id}`,
  );
  const guarded = useGuarded(onNotice);
  const [confirming, setConfirming] = useState(false);
  const [currency, setCurrency] = useState<Currency>('JOD');
  const current = (wanted: Currency): string => {
    const found =
      prices.state.status === 'ready'
        ? prices.state.data.items.find(
            (p) => p.current && p.currency === wanted,
          )
        : undefined;
    return found === undefined
      ? t('variant.notSet')
      : money(found.amountFils, wanted);
  };
  const archived = variant.status === 'ARCHIVED';

  function savePrice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fils = parseMoney(field(new FormData(form), 'price'), currency);
    if (fils === null) {
      onNotice(t('variant.priceInvalid'));
      return;
    }
    void guarded.run(async () => {
      await staffApi.setPrice(variant.id, fils, currency);
      form.reset();
      prices.reload();
      onNotice(t('variant.priceSaved'));
    });
  }

  function saveMode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const mode = field(new FormData(event.currentTarget), 'mode') as Mode;
    void guarded.run(async () => {
      await staffApi.setMode(variant.id, variant.updatedAt, mode);
      onChanged();
      onNotice(t('variant.modeSaved'));
    });
  }

  function saveAttributes(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = parseAttributes(
      field(new FormData(event.currentTarget), 'attributes'),
    );
    if (parsed === null) {
      onNotice(t('editor.attributesError'));
      return;
    }
    void guarded.run(async () => {
      await staffApi.patchVariant(variant.id, variant.updatedAt, parsed);
      onChanged();
      onNotice(t('variant.saved'));
    });
  }

  function toggle() {
    void guarded.run(async () => {
      await staffApi.variantStatus(
        variant.id,
        archived ? 'restore' : 'archive',
      );
      onChanged();
    });
  }

  function erase() {
    setConfirming(false);
    void guarded.run(async () => {
      const result = await staffApi.eraseVariant(variant.id);
      onNotice(
        result.outcome === 'DELETED'
          ? t('variant.deleted')
          : t('variant.usedArchived'),
      );
      onChanged();
    });
  }

  return (
    <li className="panel variant" data-testid={`variant-${variant.sku}`}>
      <h3>
        <span dir="ltr">{variant.sku}</span>{' '}
        <small>{label(variant.fulfillmentMode)}</small>{' '}
        <small>{label(variant.status)}</small>
      </h3>
      <p>
        {t('variant.price', { price: current('JOD') })}
        {' · '}
        {t('variant.priceUsd', { price: current('USD') })}
      </p>
      <form
        aria-label={t('variant.priceForm', { sku: variant.sku })}
        onSubmit={savePrice}
      >
        <label>
          {t('variant.newPrice')}
          <input name="price" inputMode="decimal" maxLength={10} />
        </label>
        <label>
          {t('money.currency')}
          <select
            value={currency}
            onChange={(e) => setCurrency(e.target.value as Currency)}
          >
            {CURRENCIES.map((code) => (
              <option key={code} value={code}>
                {t(`money.${code}`)}
              </option>
            ))}
          </select>
        </label>
        <button type="submit">{t('variant.savePrice')}</button>
      </form>
      <form
        key={`mode-${variant.updatedAt}`}
        aria-label={t('variant.modeForm', { sku: variant.sku })}
        onSubmit={saveMode}
      >
        <label>
          {t('editor.fulfillment')}
          <select name="mode" defaultValue={variant.fulfillmentMode}>
            {MODES.map((mode) => (
              <option key={mode} value={mode}>
                {label(mode)}
              </option>
            ))}
          </select>
        </label>
        <button type="submit">{t('variant.saveMode')}</button>
      </form>
      <StockLine variant={variant} onNotice={onNotice} />
      <form
        key={variant.updatedAt}
        aria-label={t('variant.attributesForm', { sku: variant.sku })}
        onSubmit={saveAttributes}
      >
        <label>
          {t('editor.attributes')}
          <textarea
            name="attributes"
            rows={2}
            defaultValue={showAttributes(variant.attributes)}
          />
        </label>
        <button type="submit">{t('variant.saveAttributes')}</button>
      </form>
      <div className="row">
        <button type="button" onClick={toggle}>
          {archived ? t('editor.restore') : t('editor.archive')}
        </button>
        {confirming ? (
          <>
            <button type="button" onClick={erase}>
              {t('editor.confirmDelete')}
            </button>
            <button type="button" onClick={() => setConfirming(false)}>
              {t('editor.keep')}
            </button>
          </>
        ) : (
          <button type="button" onClick={() => setConfirming(true)}>
            {t('variant.delete')}
          </button>
        )}
      </div>
      {guarded.prompt}
    </li>
  );
}
