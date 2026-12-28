import { useState, type FormEvent } from 'react';
import { staffApi, type Variant } from './api';
import { encode } from './file';
import { field } from './form';
import { useStaffLocale } from './i18n/locale';
import { ImagePicker } from './ImagePicker';
import { useGuarded } from './useGuarded';
import { useStaffLoad } from './useStaffLoad';

export function ImagesPanel({
  productId,
  variants,
  onNotice,
}: {
  productId: string;
  variants: Variant[];
  onNotice: (message: string) => void;
}) {
  const { t } = useStaffLocale();
  const images = useStaffLoad(
    (signal) => staffApi.images(productId, signal),
    `images:${productId}`,
  );
  const [file, setFile] = useState<File | null>(null);
  const [round, setRound] = useState(0);
  const guarded = useGuarded(onNotice);
  const status = {
    PENDING: t('image.status.PENDING'),
    CLEAN: t('image.status.CLEAN'),
    REJECTED: t('image.status.REJECTED'),
  };

  function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (file === null) {
      onNotice(t('image.pick'));
      return;
    }
    const variantId = field(new FormData(event.currentTarget), 'variantId');
    void guarded.run(async () => {
      await staffApi.uploadImage(
        productId,
        await encode(file),
        variantId === '' ? null : variantId,
      );
      setFile(null);
      setRound((n) => n + 1);
      images.reload();
      onNotice(t('image.uploaded'));
    });
  }

  return (
    <section className="panel images" aria-label={t('image.title')}>
      <h3>{t('image.title')}</h3>
      {images.state.status === 'ready' ? (
        images.state.data.items.length === 0 ? (
          <p>{t('image.empty')}</p>
        ) : (
          <ul className="plain">
            {images.state.data.items.map((item, index) => (
              <li key={item.id}>
                {t('image.line', {
                  number: String(index + 1),
                  status: status[item.scanStatus],
                })}
              </li>
            ))}
          </ul>
        )
      ) : null}
      <form aria-label={t('image.form')} onSubmit={upload}>
        <ImagePicker key={round} file={file} onChange={setFile} />
        <label>
          {t('image.forItem')}
          <select name="variantId" defaultValue="">
            <option value="">{t('image.allItems')}</option>
            {variants.map((v) => (
              <option key={v.id} value={v.id}>
                {t('image.item', { sku: v.sku })}
              </option>
            ))}
          </select>
        </label>
        <button type="submit">{t('image.upload')}</button>
      </form>
      {guarded.prompt}
    </section>
  );
}
