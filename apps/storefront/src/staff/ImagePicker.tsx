import { useEffect, useMemo, useState } from 'react';
import { useStaffLocale } from './i18n/locale';

const TYPES = ['image/png', 'image/jpeg'];
const MAX_BYTES = 5 * 1024 * 1024;

export function ImagePicker({
  file,
  onChange,
}: {
  file: File | null;
  onChange: (file: File | null) => void;
}) {
  const { t } = useStaffLocale();
  const [problem, setProblem] = useState<string | null>(null);
  const url = useMemo(
    () =>
      file !== null && typeof URL.createObjectURL === 'function'
        ? URL.createObjectURL(file)
        : null,
    [file],
  );

  useEffect(
    () => () => {
      if (url !== null) {
        URL.revokeObjectURL(url);
      }
    },
    [url],
  );

  return (
    <div className="picker">
      <label>
        {t('image.choose')}
        <input
          type="file"
          name="image"
          accept="image/png,image/jpeg"
          onChange={(event) => {
            const chosen = event.currentTarget.files?.[0] ?? null;
            if (chosen !== null && !TYPES.includes(chosen.type)) {
              event.currentTarget.value = '';
              setProblem(t('image.type'));
              onChange(null);
              return;
            }
            if (chosen !== null && chosen.size > MAX_BYTES) {
              event.currentTarget.value = '';
              setProblem(t('image.size'));
              onChange(null);
              return;
            }
            setProblem(null);
            onChange(chosen);
          }}
        />
      </label>
      {problem === null ? null : <p role="alert">{problem}</p>}
      <div className="square">
        {url === null ? (
          <span>{t('image.none')}</span>
        ) : (
          <img src={url} alt={t('image.preview')} />
        )}
      </div>
    </div>
  );
}
