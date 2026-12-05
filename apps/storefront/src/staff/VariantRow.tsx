import { useState, type FormEvent } from 'react';
import { field } from './form';
import { staffApi, type Variant } from './api';
import { parseAttributes, showAttributes } from './attributes';
import { parseKwd, showKwd } from './money';
import { useGuarded } from './useGuarded';
import { useStaffLoad } from './useStaffLoad';

export function VariantRow({
  variant,
  onChanged,
  onNotice,
}: {
  variant: Variant;
  onChanged: () => void;
  onNotice: (message: string) => void;
}) {
  const prices = useStaffLoad(
    (signal) => staffApi.prices(variant.id, signal),
    `prices:${variant.id}`,
  );
  const guarded = useGuarded(onNotice);
  const [confirming, setConfirming] = useState(false);
  const current =
    prices.state.status === 'ready'
      ? prices.state.data.items.find((p) => p.current)
      : undefined;
  const archived = variant.status === 'ARCHIVED';

  function savePrice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fils = parseKwd(field(new FormData(form), 'price'));
    if (fils === null) {
      onNotice('Enter a price in KWD with up to 3 decimals.');
      return;
    }
    void guarded.run(async () => {
      await staffApi.setPrice(variant.id, fils);
      form.reset();
      prices.reload();
      onNotice('Price saved.');
    });
  }

  function saveAttributes(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = parseAttributes(
      field(new FormData(event.currentTarget), 'attributes'),
    );
    if (parsed === null) {
      onNotice('Attributes need one key=value per line.');
      return;
    }
    void guarded.run(async () => {
      await staffApi.patchVariant(variant.id, variant.updatedAt, parsed);
      onChanged();
      onNotice('Item saved.');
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
          ? 'Item deleted.'
          : 'This item is used, so it was archived instead.',
      );
      onChanged();
    });
  }

  return (
    <li className="panel" data-testid={`variant-${variant.sku}`}>
      <h3>
        {variant.sku} <small>{variant.fulfillmentMode}</small>{' '}
        <small>{variant.status}</small>
      </h3>
      <p>
        Price: {current === undefined ? 'not set' : showKwd(current.amountFils)}
      </p>
      <form aria-label={`Price for ${variant.sku}`} onSubmit={savePrice}>
        <label>
          New price (KWD)
          <input name="price" inputMode="decimal" maxLength={10} />
        </label>
        <button type="submit">Save price</button>
      </form>
      <form
        key={variant.updatedAt}
        aria-label={`Attributes for ${variant.sku}`}
        onSubmit={saveAttributes}
      >
        <label>
          Attributes
          <textarea
            name="attributes"
            rows={2}
            defaultValue={showAttributes(variant.attributes)}
          />
        </label>
        <button type="submit">Save attributes</button>
      </form>
      <div className="row">
        <button type="button" onClick={toggle}>
          {archived ? 'Restore' : 'Archive'}
        </button>
        {confirming ? (
          <>
            <button type="button" onClick={erase}>
              Confirm delete
            </button>
            <button type="button" onClick={() => setConfirming(false)}>
              Keep
            </button>
          </>
        ) : (
          <button type="button" onClick={() => setConfirming(true)}>
            Delete
          </button>
        )}
      </div>
      {guarded.prompt}
    </li>
  );
}
