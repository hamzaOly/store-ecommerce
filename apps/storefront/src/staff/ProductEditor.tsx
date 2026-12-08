import { useRef, useState, type FormEvent } from 'react';
import { field } from './form';
import {
  staffApi,
  StaffApiError,
  type Category,
  type Mode,
  type ProductFields,
} from './api';
import { parseAttributes } from './attributes';
import { createWhole, type Progress, type Step } from './createWhole';
import { useLabel } from './i18n/labels';
import { ImagePicker } from './ImagePicker';
import { ImagesPanel } from './ImagesPanel';
import { useStaffLocale } from './i18n/locale';
import { parseKwd } from './money';
import { useGuarded } from './useGuarded';
import { useStaffLoad } from './useStaffLoad';
import { VariantRow } from './VariantRow';

const MODES: Mode[] = ['HYBRID', 'WAREHOUSE', 'DROPSHIPPING'];
const STEPS = {
  product: 'editor.step.product',
  item: 'editor.step.item',
  stock: 'editor.step.stock',
  image: 'editor.step.image',
  price: 'editor.step.price',
} as const;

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
  const [image, setImage] = useState<File | null>(null);
  const [resume, setResume] = useState<Step | null>(null);
  const progress = useRef<Progress>({ step: null });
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
    const data = new FormData(event.currentTarget);
    const fields = fieldsOf(data);
    if (product === null) {
      createAll(data, fields);
      return;
    }
    void guarded.run(async () => {
      const { slug: _slug, ...rest } = fields;
      await staffApi.patchProduct(product.id, product.updatedAt, rest);
      setNotice(t('editor.saved'));
      detail.reload();
    });
  }

  function createAll(data: FormData, fields: ProductFields) {
    const fils = parseKwd(read(data, 'price'));
    if (fils === null) {
      setNotice(t('variant.priceInvalid'));
      return;
    }
    const raw = read(data, 'quantity');
    if (raw !== '' && !/^\d{1,7}$/.test(raw)) {
      setNotice(t('editor.quantityInvalid'));
      return;
    }
    const whole = {
      product: fields,
      sku: read(data, 'sku').toUpperCase(),
      mode: read(data, 'mode') as Mode,
      fils,
      quantity: raw === '' ? 0 : Number(raw),
      image,
    };
    void guarded.run(
      async () => {
        try {
          const created = await createWhole(whole, progress.current);
          setResume(null);
          setNotice(t('editor.createdWhole'));
          onOpen(created);
        } catch (error) {
          const again =
            error instanceof StaffApiError && error.code === 'step_up_required';
          if (!again && progress.current.productId !== undefined) {
            setResume(progress.current.step);
          }
          throw error;
        }
      },
      { sku: whole.sku },
    );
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
    void guarded.run(
      async () => {
        await staffApi.createVariant(
          product.id,
          read(data, 'sku').toUpperCase(),
          read(data, 'mode') as Mode,
          attributes,
        );
        form.reset();
        setNotice(t('editor.itemAdded'));
        detail.reload();
      },
      { sku: read(data, 'sku').toUpperCase() },
    );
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
            autoComplete="off"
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
        {product === null ? (
          <fieldset>
            <legend>{t('editor.firstItem')}</legend>
            <label>
              {t('editor.sku')}
              <input
                name="sku"
                autoComplete="off"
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
              {t('editor.price')}
              <input name="price" required inputMode="decimal" maxLength={10} />
            </label>
            <label>
              {t('editor.quantity')}
              <input name="quantity" inputMode="numeric" maxLength={7} />
            </label>
            <ImagePicker file={image} onChange={setImage} />
          </fieldset>
        ) : null}
        <button type="submit">{t('editor.save')}</button>
      </form>
      {resume === null ? null : (
        <output>{t('editor.resume', { step: t(STEPS[resume]) })}</output>
      )}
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
          <ImagesPanel
            productId={product.id}
            variants={product.variants}
            onNotice={setNotice}
          />
          <form aria-label={t('editor.addItemForm')} onSubmit={addVariant}>
            <label>
              {t('editor.sku')}
              <input
                name="sku"
                autoComplete="off"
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
