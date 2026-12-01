import { useState, type FormEvent } from 'react';
import { ApiRefusal, authApi, kuwaitPhone } from '../api';
import { PageHeading } from '../Heading';
import { useLocale } from '../i18n/locale';
import type { MessageKey } from '../i18n/messages';
import { useRouter } from '../router';
import { useStore } from '../store';

function signInError(error: unknown): MessageKey {
  const code = error instanceof ApiRefusal ? error.code : '';
  if (code === 'try_later' || code === 'rate_limited') {
    return 'signIn.error.try_later';
  }
  if (code === 'invalid_code' || code === 'sign_in_refused') {
    return `signIn.error.${code}` as MessageKey;
  }
  if (code === 'invalid_request') {
    return 'signIn.error.phone';
  }
  return 'signIn.error.generic';
}

export function SignInPage({
  next,
  mode,
}: {
  next: string;
  mode: 'signIn' | 'verify';
}) {
  const { locale, t } = useLocale();
  const { navigate } = useRouter();
  const { refresh } = useStore();
  const [local, setLocal] = useState('');
  const [phone, setPhone] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);

  const sendCode = async (event: FormEvent) => {
    event.preventDefault();
    const full = kuwaitPhone(local);
    if (full === null) {
      setError('signIn.error.phone');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await (mode === 'signIn'
        ? authApi.requestCode(full, locale)
        : authApi.requestPhone(full, locale));
      setPhone(full);
    } catch (e) {
      setError(signInError(e));
    } finally {
      setBusy(false);
    }
  };

  const verify = async (event: FormEvent) => {
    event.preventDefault();
    if (phone === null) {
      return;
    }
    if (!/^[0-9]{6}$/.test(code)) {
      setError('signIn.error.code');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await (mode === 'signIn'
        ? authApi.verifyCode(phone, code, locale)
        : authApi.verifyPhone(phone, code));
      await refresh();
      navigate(next);
    } catch (e) {
      setError(signInError(e));
      setBusy(false);
    }
  };

  const inputClass = 'min-h-11 w-full rounded border border-line px-3';
  const buttonClass =
    'mt-4 min-h-11 w-full rounded bg-accent px-4 text-surface disabled:opacity-50';

  return (
    <div className="mx-auto max-w-md">
      <PageHeading>
        {mode === 'signIn' ? t('signIn.title') : t('verify.title')}
      </PageHeading>
      <p className="mt-2 text-subtle">
        {mode === 'signIn' ? t('signIn.intro') : t('verify.intro')}
      </p>
      <p role="alert" className="mt-4 min-h-6 text-sm">
        {error !== null && t(error)}
      </p>
      {phone === null ? (
        <form onSubmit={(e) => void sendCode(e)} noValidate>
          <label htmlFor="phone" className="block font-semibold">
            {t('signIn.phone')}
          </label>
          <div className="mt-1 flex gap-2" dir="ltr">
            <span className="flex min-h-11 items-center rounded border border-line bg-muted px-3">
              +965
            </span>
            <input
              id="phone"
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              aria-describedby="phone-hint"
              maxLength={10}
              value={local}
              onChange={(e) => setLocal(e.target.value)}
              className={inputClass}
            />
          </div>
          <p id="phone-hint" className="mt-1 text-sm text-subtle">
            {t('signIn.phoneHint')}
          </p>
          <button type="submit" disabled={busy} className={buttonClass}>
            {t('signIn.send')}
          </button>
        </form>
      ) : (
        <form onSubmit={(e) => void verify(e)} noValidate>
          <label htmlFor="code" className="block font-semibold">
            {t('signIn.code')}
          </label>
          <input
            id="code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            aria-describedby="code-hint"
            maxLength={6}
            dir="ltr"
            value={code}
            onChange={(e) => setCode(e.target.value.trim())}
            className={`mt-1 ${inputClass}`}
          />
          <p id="code-hint" className="mt-1 text-sm text-subtle">
            {t('signIn.codeHint', { phone })}
          </p>
          <button type="submit" disabled={busy} className={buttonClass}>
            {t('signIn.verify')}
          </button>
          <button
            type="button"
            onClick={() => {
              setPhone(null);
              setCode('');
              setError(null);
            }}
            className="mt-2 min-h-11 w-full rounded border border-line px-4"
          >
            {t('signIn.change')}
          </button>
        </form>
      )}
      {mode === 'signIn' && (
        <div className="mt-8 border-t border-line pt-6">
          <button
            type="button"
            disabled
            aria-describedby="social-soon"
            className="min-h-11 w-full rounded border border-line px-4 opacity-50"
          >
            {t('signIn.google')}
          </button>
          <button
            type="button"
            disabled
            aria-describedby="social-soon"
            className="mt-2 min-h-11 w-full rounded border border-line px-4 opacity-50"
          >
            {t('signIn.apple')}
          </button>
          <p id="social-soon" className="mt-2 text-sm text-subtle">
            {t('signIn.socialSoon')}
          </p>
        </div>
      )}
    </div>
  );
}
