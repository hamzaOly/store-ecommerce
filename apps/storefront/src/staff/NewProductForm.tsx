import { useRef, useState, type FormEvent } from 'react';
import { staffApi, type Category } from './api';
import { encode } from './file';
import { field } from './form';
import { useStaffLocale } from './i18n/locale';
import { ImagePicker } from './ImagePicker';
import { parseMoney, suggestDollars } from './money';
import { messageFor, useGuarded } from './useGuarded';

function read(form: FormData, key: string): string {
  return field(form, key).trim();
}

export function NewProductForm({
  categories,
  onOpen,
}: {
  categories: Category[];
  onOpen: (id: string, notice?: string) => void;
}) {
  const { t, locale } = useStaffLocale();
  const [notice, setNotice] = useState<string | null>(null);
  const [image, setImage] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [dollars, setDollars] = useState('');
  const typed = useRef(false);
  const requestKey = useRef(crypto.randomUUID());
  const guarded = useGuarded(setNotice);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const amountFils = parseMoney(read(data, 'price'), 'JOD');
    if (amountFils === null) {
      setNotice(t('variant.priceInvalid'));
      return;
    }
    const amountUsdCents =
      dollars.trim() === '' ? undefined : parseMoney(dollars, 'USD');
    if (amountUsdCents === null) {
      setNotice(t('variant.priceInvalid'));
      return;
    }
    const raw = read(data, 'quantity');
    if (!/^\d{1,7}$/.test(raw)) {
      setNotice(t('editor.quantityInvalid'));
      return;
    }
    const input = {
      requestKey: requestKey.current,
      categoryId: read(data, 'categoryId'),
      nameAr: read(data, 'nameAr'),
      nameEn: read(data, 'nameEn'),
      descriptionAr: read(data, 'descriptionAr'),
      descriptionEn: read(data, 'descriptionEn'),
      amountFils,
      ...(amountUsdCents === undefined ? {} : { amountUsdCents }),
      quantity: Number(raw),
    };
    setNotice(null);
    setBusy(true);
    void guarded
      .run(async () => {
        const made = await staffApi.quickProduct(input);
        if (image === null) {
          onOpen(made.id, t('quick.saved'));
          return;
        }
        try {
          await staffApi.uploadImage(made.id, await encode(image), null);
          onOpen(made.id, t('quick.saved'));
        } catch (error) {
          onOpen(
            made.id,
            t('quick.photoFailed', { reason: messageFor(error, t) }),
          );
        }
      })
      .finally(() => setBusy(false));
  }

  return (
    <>
      {notice === null ? null : <output>{notice}</output>}
      <form
        className="panel fields"
        aria-label={t('editor.product')}
        autoComplete="off"
        onSubmit={submit}
      >
        <p>{t('quick.hint')}</p>
        <label>
          {t('editor.nameAr')}
          <input name="nameAr" required maxLength={200} dir="rtl" />
        </label>
        <label>
          {t('editor.nameEn')}
          <input name="nameEn" required maxLength={200} dir="ltr" />
        </label>
        <label>
          {t('editor.category')}
          <select name="categoryId" required defaultValue="">
            <option value="" disabled>
              {t('editor.choose')}
            </option>
            {categories
              .filter((c) => c.status === 'ACTIVE')
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {locale === 'ar' ? c.nameAr : c.nameEn}
                </option>
              ))}
          </select>
        </label>
        <label>
          {t('editor.price')}
          <input
            name="price"
            required
            inputMode="decimal"
            maxLength={10}
            dir="ltr"
            onChange={(e) => {
              if (!typed.current) {
                setDollars(suggestDollars(e.target.value));
              }
            }}
          />
        </label>
        <label>
          {t('editor.priceUsd')}
          <input
            name="priceUsd"
            inputMode="decimal"
            maxLength={9}
            dir="ltr"
            value={dollars}
            onChange={(e) => {
              typed.current = true;
              setDollars(e.target.value);
            }}
          />
          <small>{t('editor.priceUsdHint')}</small>
        </label>
        <label>
          {t('quick.quantity')}
          <input
            name="quantity"
            required
            inputMode="numeric"
            maxLength={7}
            defaultValue="1"
            dir="ltr"
          />
        </label>
        <ImagePicker file={image} onChange={setImage} />
        <details>
          <summary>{t('quick.more')}</summary>
          <label>
            {t('editor.descAr')}
            <textarea name="descriptionAr" rows={3} dir="rtl" />
          </label>
          <label>
            {t('editor.descEn')}
            <textarea name="descriptionEn" rows={3} dir="ltr" />
          </label>
        </details>
        <button type="submit" disabled={busy}>
          {busy ? t('quick.saving') : t('editor.save')}
        </button>
      </form>
      {guarded.prompt}
    </>
  );
}
