import { useState, type FormEvent } from 'react';
import { field } from './form';
import { staffApi } from './api';
import { useStaffLocale } from './i18n/locale';

export function StepUp({
  onDone,
  onCancel,
}: {
  onDone: () => void;
  onCancel: () => void;
}) {
  const { t } = useStaffLocale();
  const [failed, setFailed] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await staffApi.stepUp(field(form, 'code'));
      onDone();
    } catch {
      setFailed(true);
    }
  }

  return (
    <form
      className="panel"
      aria-label={t('stepup.label')}
      onSubmit={(e) => void submit(e)}
    >
      <p>{t('stepup.text')}</p>
      <label>
        {t('signin.code')}
        <input
          name="code"
          inputMode="numeric"
          dir="ltr"
          autoComplete="one-time-code"
          required
          maxLength={6}
        />
      </label>
      {failed ? <p role="alert">{t('stepup.rejected')}</p> : null}
      <button type="submit">{t('stepup.confirm')}</button>
      <button type="button" onClick={onCancel}>
        {t('common.cancel')}
      </button>
    </form>
  );
}
