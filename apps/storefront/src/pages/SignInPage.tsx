import { useState, type FormEvent } from 'react';
import { ApiRefusal, authApi } from '../api';
import { PageHeading } from '../Heading';
import { useLocale } from '../i18n/locale';
import type { MessageKey } from '../i18n/messages';
import {
  COUNTRIES,
  KUWAIT,
  latinDigits,
  splitInternational,
  toE164,
} from '../phone';
import { useRouter } from '../router';
import { FieldError } from '../FieldError';
import { useStore } from '../store';
import { FIELD, LABEL, PRIMARY, SECONDARY, SELECT } from '../ui';

const OTHER = 'other';
const LRI = String.fromCharCode(0x2066);
const PDI = String.fromCharCode(0x2069);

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
  const [dial, setDial] = useState(KUWAIT);
  const [local, setLocal] = useState('');
  const [phone, setPhone] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);

  const sendCode = async (event: FormEvent) => {
    event.preventDefault();
    const full = toE164(dial, local);
    if (full === null) {
      setError(
        dial === KUWAIT ? 'signIn.error.phoneKuwait' : 'signIn.error.phone',
      );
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

  const phoneWrong =
    error === 'signIn.error.phone' || error === 'signIn.error.phoneKuwait';
  const onNumber = (value: string) => {
    const text = latinDigits(value);
    const pasted = splitInternational(text);
    if (pasted === null) {
      setLocal(text);
    } else {
      setDial(pasted.dial);
      setLocal(pasted.local);
    }
  };
  const codeWrong =
    error === 'signIn.error.code' || error === 'signIn.error.invalid_code';
  const buttonClass = `${PRIMARY} mt-4 w-full`;
  const secondaryClass = `${SECONDARY} w-full`;

  return (
    <div className="mx-auto max-w-md sm:mt-4 sm:max-w-lg sm:rounded-lg sm:border sm:border-line sm:p-8">
      <span
        aria-hidden="true"
        className="mb-4 flex size-12 items-center justify-center rounded-full bg-gold-50 text-gold-700"
      >
        <svg
          viewBox="0 0 24 24"
          className="size-6"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {mode === 'signIn' ? (
            <>
              <rect x="7" y="2.5" width="10" height="19" rx="2" />
              <path d="M11 18h2" />
            </>
          ) : (
            <>
              <path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6z" />
              <path d="m9 12 2 2 4-4" />
            </>
          )}
        </svg>
      </span>
      <PageHeading>
        {mode === 'signIn' ? t('signIn.title') : t('verify.title')}
      </PageHeading>
      <p className="mt-2 text-subtle">
        {mode === 'signIn' ? t('signIn.intro') : t('verify.intro')}
      </p>
      <div className="mt-4 min-h-6">
        {error !== null && !phoneWrong && !codeWrong && (
          <FieldError id="signin-error" role="alert">
            {t(error)}
          </FieldError>
        )}
      </div>
      {phone === null ? (
        <form onSubmit={(e) => void sendCode(e)} noValidate>
          <label htmlFor="phone" className={LABEL}>
            {t('signIn.phone')}
          </label>
          <div className="mt-1 flex flex-col gap-2 sm:flex-row" dir="ltr">
            <select
              aria-label={t('signIn.country')}
              dir={locale === 'ar' ? 'rtl' : 'ltr'}
              value={dial === '' ? OTHER : dial}
              onChange={(e) =>
                setDial(e.target.value === OTHER ? '' : e.target.value)
              }
              className={SELECT}
            >
              {COUNTRIES.map((c) => (
                <option key={c.dial} value={c.dial}>
                  {`${locale === 'ar' ? c.ar : c.en} ${LRI}${c.dial}${PDI}`}
                </option>
              ))}
              <option value={OTHER}>{t('signIn.countryOther')}</option>
            </select>
            <input
              id="phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              aria-describedby={
                phoneWrong ? 'signin-error phone-hint' : 'phone-hint'
              }
              aria-invalid={phoneWrong}
              maxLength={20}
              value={local}
              onChange={(e) => onNumber(e.target.value)}
              className={`${FIELD} min-w-0 tabular-nums sm:flex-1`}
            />
          </div>
          {phoneWrong && (
            <FieldError id="signin-error" role="alert">
              {t(error)}
            </FieldError>
          )}
          <p id="phone-hint" className="mt-1 text-caption text-subtle">
            {dial === '' ? t('signIn.phoneHintOther') : t('signIn.phoneHint')}
          </p>
          <button type="submit" disabled={busy} className={buttonClass}>
            {t('signIn.send')}
          </button>
        </form>
      ) : (
        <form onSubmit={(e) => void verify(e)} noValidate>
          <label htmlFor="code" className={LABEL}>
            {t('signIn.code')}
          </label>
          <input
            id="code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            aria-describedby={
              codeWrong ? 'signin-error code-hint' : 'code-hint'
            }
            aria-invalid={codeWrong}
            maxLength={6}
            dir="ltr"
            value={code}
            onChange={(e) => setCode(e.target.value.trim())}
            className={`${FIELD} mt-1 text-center text-h2 font-semibold tracking-[0.5em] tabular-nums`}
          />
          {codeWrong && (
            <FieldError id="signin-error" role="alert">
              {t(error)}
            </FieldError>
          )}
          <p id="code-hint" className="mt-1 text-caption text-subtle">
            {t('signIn.codeHint', { phone: `\u2066${phone}\u2069` })}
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
            className={`${secondaryClass} mt-2`}
          >
            {t('signIn.change')}
          </button>
        </form>
      )}
      {mode === 'signIn' && (
        <div className="mt-8 space-y-3 border-t border-line pt-6">
          <button
            type="button"
            disabled
            aria-describedby="social-soon"
            className={secondaryClass}
          >
            {t('signIn.google')}
          </button>
          <button
            type="button"
            disabled
            aria-describedby="social-soon"
            className={secondaryClass}
          >
            {t('signIn.apple')}
          </button>
          <p id="social-soon" className="text-caption text-subtle">
            {t('signIn.socialSoon')}
          </p>
        </div>
      )}
    </div>
  );
}
