import { useState, type FormEvent } from 'react';
import { field } from './form';
import { staffApi, type Category, type Mode, type ProductFields } from './api';
import { parseAttributes } from './attributes';
import { useGuarded } from './useGuarded';
import { useStaffLoad } from './useStaffLoad';
import { VariantRow } from './VariantRow';

const MODES: Mode[] = ['HYBRID', 'WAREHOUSE', 'DROPSHIPPING'];

function read(form: FormData, key: string): string {
  return field(form, key).trim();
}

export function ProductEditor({
  id,
  categories,
  onOpen,
  onBack,
}: {
  id: string | null;
  categories: Category[];
  onOpen: (id: string) => void;
  onBack: () => void;
}) {
  const detail = useStaffLoad(
    (signal) =>
      id === null ? Promise.resolve(null) : staffApi.product(id, signal),
    `product:${id ?? 'new'}`,
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const guarded = useGuarded(setNotice);

  if (detail.state.status === 'loading') {
    return <output>Loading</output>;
  }
  if (detail.state.status === 'error') {
    return (
      <p role="alert">
        Could not load the item.{' '}
        <button type="button" onClick={onBack}>
          Back
        </button>
      </p>
    );
  }
  const product = detail.state.data;

  function fieldsOf(form: FormData): ProductFields {
    return {
      categoryId: read(form, 'categoryId'),
      slug: read(form, 'slug'),
      nameAr: read(form, 'nameAr'),
      nameEn: read(form, 'nameEn'),
      descriptionAr: read(form, 'descriptionAr'),
      descriptionEn: read(form, 'descriptionEn'),
    };
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = fieldsOf(new FormData(event.currentTarget));
    void guarded.run(async () => {
      if (product === null) {
        const created = await staffApi.createProduct(fields);
        setNotice('Saved.');
        onOpen(created.id);
        return;
      }
      const { slug: _slug, ...rest } = fields;
      await staffApi.patchProduct(product.id, product.updatedAt, rest);
      setNotice('Saved.');
      detail.reload();
    });
  }

  function addVariant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const attributes = parseAttributes(read(data, 'attributes'));
    if (product === null || attributes === null) {
      setNotice('Attributes need one key=value per line.');
      return;
    }
    void guarded.run(async () => {
      await staffApi.createVariant(
        product.id,
        read(data, 'sku').toUpperCase(),
        read(data, 'mode') as Mode,
        attributes,
      );
      form.reset();
      setNotice('Item added.');
      detail.reload();
    });
  }

  function toggle() {
    if (product === null) {
      return;
    }
    void guarded.run(async () => {
      await staffApi.productStatus(
        product.id,
        product.status === 'ARCHIVED' ? 'restore' : 'archive',
      );
      detail.reload();
    });
  }

  function erase() {
    if (product === null) {
      return;
    }
    setConfirming(false);
    void guarded.run(async () => {
      const result = await staffApi.eraseProduct(product.id);
      if (result.outcome === 'DELETED') {
        onBack();
        return;
      }
      setNotice('This product is used, so it was archived instead.');
      detail.reload();
    });
  }

  return (
    <section>
      <button type="button" onClick={onBack}>
        Back to products
      </button>
      <h2>{product === null ? 'New product' : product.nameEn}</h2>
      {notice === null ? null : <output>{notice}</output>}
      <form
        key={product?.updatedAt ?? 'new'}
        aria-label="Product"
        onSubmit={save}
      >
        <label>
          Category
          <select
            name="categoryId"
            required
            defaultValue={product?.categoryId ?? ''}
          >
            <option value="" disabled>
              Choose
            </option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nameEn}
              </option>
            ))}
          </select>
        </label>
        <label>
          Slug
          <input
            name="slug"
            required
            readOnly={product !== null}
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            maxLength={120}
            defaultValue={product?.slug ?? ''}
          />
        </label>
        <label>
          Name (English)
          <input
            name="nameEn"
            required
            maxLength={200}
            defaultValue={product?.nameEn ?? ''}
          />
        </label>
        <label>
          Name (Arabic)
          <input
            name="nameAr"
            required
            maxLength={200}
            dir="rtl"
            defaultValue={product?.nameAr ?? ''}
          />
        </label>
        <label>
          Description (English)
          <textarea
            name="descriptionEn"
            rows={3}
            defaultValue={product?.descriptionEn ?? ''}
          />
        </label>
        <label>
          Description (Arabic)
          <textarea
            name="descriptionAr"
            rows={3}
            dir="rtl"
            defaultValue={product?.descriptionAr ?? ''}
          />
        </label>
        <button type="submit">Save</button>
      </form>
      {guarded.prompt}
      {product === null ? null : (
        <>
          <div className="row">
            <span>Status: {product.status}</span>
            <button type="button" onClick={toggle}>
              {product.status === 'ARCHIVED' ? 'Restore' : 'Archive'}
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
                Delete product
              </button>
            )}
          </div>
          <h3>Items</h3>
          <ul className="plain">
            {product.variants.map((variant) => (
              <VariantRow
                key={variant.id}
                variant={variant}
                onChanged={detail.reload}
                onNotice={setNotice}
              />
            ))}
          </ul>
          <form aria-label="Add item" onSubmit={addVariant}>
            <label>
              SKU
              <input
                name="sku"
                required
                pattern="[A-Za-z0-9][A-Za-z0-9\-]{1,63}"
                maxLength={64}
              />
            </label>
            <label>
              Fulfillment
              <select name="mode" defaultValue="HYBRID">
                {MODES.map((mode) => (
                  <option key={mode}>{mode}</option>
                ))}
              </select>
            </label>
            <label>
              Attributes
              <textarea name="attributes" rows={2} />
            </label>
            <button type="submit">Add item</button>
          </form>
        </>
      )}
    </section>
  );
}
