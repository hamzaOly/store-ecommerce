import { useEffect, useRef, useState } from 'react';
import { api, authApi } from './api';
import { FieldError } from './FieldError';
import { useLocale } from './i18n/locale';
import { SECONDARY } from './ui';
import { useLoad } from './useLoad';

const SCRIPT = 'https://accounts.google.com/gsi/client';

type GoogleId = {
  initialize: (options: {
    client_id: string;
    nonce: string;
    callback: (response: { credential?: string }) => void;
  }) => void;
  renderButton: (
    parent: HTMLElement,
    options: Record<string, string | number>,
  ) => void;
};

function googleId(): GoogleId | undefined {
  return (window as { google?: { accounts?: { id?: GoogleId } } }).google
    ?.accounts?.id;
}

let loading: Promise<GoogleId> | null = null;

function loadGoogle(): Promise<GoogleId> {
  loading ??= new Promise<GoogleId>((resolve, reject) => {
    const script = document.createElement('script');
    const settle = () => {
      const id = googleId();
      if (id === undefined) {
        loading = null;
        script.remove();
        reject(new Error('google script unavailable'));
      } else {
        resolve(id);
      }
    };
    script.src = SCRIPT;
    script.async = true;
    script.onload = settle;
    script.onerror = settle;
    document.head.append(script);
  });
  return loading;
}

export function GoogleSignIn({ onDone }: { onDone: () => Promise<void> }) {
  const { locale, t } = useLocale();
  const { state } = useLoad((signal) => api.options(signal), 'options');
  const slot = useRef<HTMLDivElement>(null);
  const done = useRef(onDone);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const clientId = state.status === 'ready' ? state.data.googleClientId : null;

  useEffect(() => {
    done.current = onDone;
  });

  useEffect(() => {
    if (clientId === null) {
      return undefined;
    }
    let live = true;
    const fail = () => {
      if (live) {
        setFailed(true);
      }
    };
    Promise.all([loadGoogle(), authApi.socialNonce()])
      .then(([id, { nonce }]) => {
        const parent = slot.current;
        if (!live || parent === null) {
          return;
        }
        id.initialize({
          client_id: clientId,
          nonce,
          callback: ({ credential }) => {
            if (!live || credential === undefined) {
              return;
            }
            setFailed(false);
            authApi
              .google(credential, locale)
              .then(() => done.current())
              .catch(() => {
                fail();
                if (live) {
                  setAttempt((n) => n + 1);
                }
              });
          },
        });
        parent.replaceChildren();
        id.renderButton(parent, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          shape: 'pill',
          text: 'continue_with',
          locale,
          width: Math.min(400, Math.max(200, parent.clientWidth)),
        });
        setReady(true);
      })
      .catch(fail);
    return () => {
      live = false;
    };
  }, [clientId, locale, attempt]);

  if (state.status === 'loading') {
    return null;
  }
  return (
    <div className="mt-8 space-y-3 border-t border-line pt-6">
      {clientId === null ? (
        <>
          <button
            type="button"
            disabled
            aria-describedby="google-soon"
            className={`${SECONDARY} w-full`}
          >
            {t('signIn.google')}
          </button>
          <p id="google-soon" className="text-caption text-subtle">
            {t('signIn.googleSoon')}
          </p>
        </>
      ) : (
        <>
          <div
            ref={slot}
            data-testid="google-button"
            className="flex min-h-11 justify-center"
          />
          {failed && (
            <FieldError id="google-error" role="alert">
              {t('signIn.googleFailed')}
            </FieldError>
          )}
          {failed && !ready && (
            <button
              type="button"
              onClick={() => {
                setFailed(false);
                setAttempt((n) => n + 1);
              }}
              className={`${SECONDARY} w-full`}
            >
              {t('catalog.retry')}
            </button>
          )}
        </>
      )}
    </div>
  );
}
