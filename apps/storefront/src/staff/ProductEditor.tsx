import { useState, type FormEvent } from 'react';
import { field } from './form';
import { staffApi, type Category, type Mode, type ProductFields } from './api';
import { parseAttributes } from './attributes';
import { useLabel } from './i18n/labels';
import { useStaffLocale } from './i18n/locale';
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
  const { t, locale } = useStaffLocale();
  const label = useLabel();
  const detail = useStaffLoad(
    (signal) =>
      id === null ? Promise.resolve(null) : staffApi.product(id, signal),
    `product:${id ?? 'new'}`,
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const guarded = useGuarded(setNotice);

  if (detail.state.status === 'loading') {
    return <output>{t('common.loading')}</output>;
  }
  if (detail.state.status === 'error') {
    return (
      <p role="alert">
        {t('editor.error')}{' '}
        <button type="button" onClick={onBack}>
          {t('common.back')}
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
        setNotice(t('editor.saved'));
        onOpen(created.id);
        return;
      }
      const { slug: _slug, ...rest } = fields;
      await staffApi.patchProduct(product.id, product.updatedAt, rest);
      setNotice(t('editor.saved'));
      detail.reload();
    });
  }

  function addVariant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const attributes = parseAttributes(read(data, 'attributes'));
    if (product === null || attributes === null) {
      setNotice(t('editor.attributesError'));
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
      setNotice(t('editor.itemAdded'));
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
      setNotice(t('editor.usedArchived'));
      detail.reload();
    });
  }

  return (
    <section>
      <button type="button" onClick={onBack}>
        {t('editor.back')}
      </button>
      <h2>
        {product === null
          ? t('catalog.new')
          : locale === 'ar'
            ? product.nameAr
            : product.nameEn}
      </h2>
      {notice === null ? null : <output>{notice}</output>}
      <form
        key={product?.updatedAt ?? 'new'}
        aria-label={t('editor.product')}
        onSubmit={save}
      >
        <label>
          {t('editor.category')}
          <select
            name="categoryId"
            required
            defaultValue={product?.categoryId ?? ''}
          >
            <option value="" disabled>
              {t('editor.choose')}
            </option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {locale === 'ar' ? c.nameAr : c.nameEn}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('catalog.slug')}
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
          {t('editor.nameEn')}
          <input
            name="nameEn"
            required
            maxLength={200}
            defaultValue={product?.nameEn ?? ''}
          />
        </label>
        <label>
          {t('editor.nameAr')}
          <input
            name="nameAr"
            required
            maxLength={200}
            dir="rtl"
            defaultValue={product?.nameAr ?? ''}
          />
        </label>
        <label>
          {t('editor.descEn')}
          <textarea
            name="descriptionEn"
            rows={3}
            defaultValue={product?.descriptionEn ?? ''}
          />
        </label>
        <label>
          {t('editor.descAr')}
          <textarea
            name="descriptionAr"
            rows={3}
            dir="rtl"
            defaultValue={product?.descriptionAr ?? ''}
          />
        </label>
        <button type="submit">{t('editor.save')}</button>
      </form>
      {guarded.prompt}
      {product === null ? null : (
        <>
          <div className="row">
            <span>{t('editor.status', { status: label(product.status) })}</span>
            <button type="button" onClick={toggle}>
              {product.status === 'ARCHIVED'
                ? t('editor.restore')
                : t('editor.archive')}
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
                {t('editor.delete')}
              </button>
            )}
          </div>
          <h3>{t('editor.items')}</h3>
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
          <form aria-label={t('editor.addItemForm')} onSubmit={addVariant}>
            <label>
              {t('editor.sku')}
              <input
                name="sku"
                required
                pattern="[A-Za-z0-9][A-Za-z0-9\-]{1,63}"
                maxLength={64}
              />
            </label>
            <label>
              {t('editor.fulfillment')}
              <select name="mode" defaultValue="HYBRID">
                {MODES.map((mode) => (
                  <option key={mode} value={mode}>
                    {label(mode)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('editor.attributes')}
              <textarea name="attributes" rows={2} />
            </label>
            <button type="submit">{t('editor.addItem')}</button>
          </form>
        </>
      )}
    </section>
  );
}
