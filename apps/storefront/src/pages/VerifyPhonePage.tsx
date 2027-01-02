import { useEffect } from 'react';
import { useLocale } from '../i18n/locale';
import { LoadFailed } from '../LoadFailed';
import { useRouter } from '../router';
import { useStore } from '../store';
import { SignInPage } from './SignInPage';

export function VerifyPhonePage({ next }: { next: string }) {
  const { t } = useLocale();
  const { session, loadFailed } = useStore();
  const { navigate } = useRouter();
  let target: string | null = null;
  if (session.status === 'anonymous') {
    const back = `/verify-phone?next=${encodeURIComponent(next)}`;
    target = `/sign-in?next=${encodeURIComponent(back)}`;
  } else if (session.status === 'signedIn' && session.session.phoneVerified) {
    target = next;
  }

  useEffect(() => {
    if (target !== null) {
      navigate(target, { replace: true });
    }
  }, [target, navigate]);

  if (session.status === 'loading' && loadFailed) {
    return <LoadFailed />;
  }
  if (session.status === 'loading' || target !== null) {
    return <p aria-live="polite">{t('catalog.loading')}</p>;
  }
  return <SignInPage mode="verify" next={next} />;
}
