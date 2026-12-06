import { useState, type FormEvent } from 'react';
import { field } from './form';
import { StaffApiError, staffApi } from './api';
import { useStaffLocale } from './i18n/locale';

export function SignIn({ onDone }: { onDone: () => void }) {
  const { t } = useStaffLocale();
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setFailed(null);
    try {
      await staffApi.signIn(
        field(form, 'login'),
        field(form, 'password'),
        field(form, 'code'),
      );
      onDone();
    } catch (error) {
      setFailed(
        error instanceof StaffApiError && error.status === 429
          ? t('signin.tooMany')
          : t('signin.failed'),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="narrow">
      <h1>{t('signin.title')}</h1>
      <form onSubmit={(e) => void submit(e)}>
        <label>
          {t('signin.login')}
          <input name="login" autoComplete="username" required maxLength={64} />
        </label>
        <label>
          {t('signin.password')}
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            required
            maxLength={512}
          />
        </label>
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
        {failed === null ? null : <p role="alert">{failed}</p>}
        <button type="submit" disabled={busy}>
          {t('signin.submit')}
        </button>
      </form>
    </main>
  );
}
