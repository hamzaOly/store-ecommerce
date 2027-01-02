import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiRefusal, orderApi, type Order } from './api';
import { HOME_COUNTRY } from './checkout/countries';
import { useLocale } from './i18n/locale';
import type { MessageKey } from './i18n/messages';
import { formatMoney } from './i18n/money';
import { ALERT, PANEL, PRIMARY, SECONDARY } from './ui';
import { useLoad } from './useLoad';

const DONE = ['PAID_VERIFIED', 'OVERPAID'];
const UNPAID = ['AWAITING_WALLET_INSTRUCTIONS', 'AWAITING_TRANSFER'];

export function isPaid(order: Order): boolean {
  return DONE.includes(order.paymentStatus);
}

export function paypalProblem(error: unknown): MessageKey {
  const reason = error instanceof ApiRefusal ? (error.reason ?? '') : '';
  if (reason === 'not_approved' || reason === 'not_started') {
    return 'paypal.notApproved';
  }
  if (reason === 'payment_declined') {
    return 'paypal.declined';
  }
  if (reason === 'payment_in_progress') {
    return 'paypal.pending';
  }
  if (
    ['order_closed', 'hold_released', 'payment_state'].includes(reason) ||
    reason === 'amount_changed'
  ) {
    return 'paypal.closed';
  }
  return 'paypal.error';
}

export function PayPalPanel({
  order,
  onPaid,
}: {
  order: Order;
  onPaid: () => void;
}) {
  const { locale, t } = useLocale();
  const { reference } = order;
  const { state, retry } = useLoad(
    (signal) => orderApi.paypalState(reference, signal),
    `paypal:${reference}`,
  );
  const [back] = useState(() =>
    new URLSearchParams(window.location.search).get('paypal'),
  );
  const [busy, setBusy] = useState<'opening' | 'checking' | null>(
    back === 'return' ? 'checking' : null,
  );
  const [problem, setProblem] = useState<MessageKey | null>(
    back === 'cancel' ? 'paypal.cancelled' : null,
  );
  const checked = useRef(false);

  const capture = useCallback(() => {
    orderApi
      .paypalCapture(reference)
      .then((result) => {
        if (result.status === 'COMPLETED') {
          onPaid();
        } else {
          retry();
        }
      })
      .catch((error: unknown) => setProblem(paypalProblem(error)))
      .finally(() => setBusy(null));
  }, [onPaid, reference, retry]);

  const check = () => {
    setBusy('checking');
    setProblem(null);
    capture();
  };

  useEffect(() => {
    if (back === null || checked.current) {
      return;
    }
    checked.current = true;
    window.history.replaceState(null, '', window.location.pathname);
    if (back === 'return') {
      capture();
    }
  }, [back, capture]);

  if (state.status !== 'ready' || !state.data.enabled) {
    return null;
  }
  if (order.currency !== 'USD') {
    return <p className="mt-4 text-sm text-subtle">{t('paypal.dollarOnly')}</p>;
  }
  const { status } = state.data;
  const waiting = status === 'PENDING' || status === 'CAPTURING';
  const review = status === 'REVIEW' || status === 'COMPLETED';
  const payable =
    order.status === 'OPEN' &&
    order.holds !== 'RELEASED' &&
    UNPAID.includes(order.paymentStatus);
  if (!payable && !waiting && !review && problem === null && busy === null) {
    return null;
  }

  const pay = () => {
    setBusy('opening');
    setProblem(null);
    orderApi
      .paypalStart(reference)
      .then(({ approveUrl }) => window.location.assign(approveUrl))
      .catch((error: unknown) => {
        setProblem(paypalProblem(error));
        setBusy(null);
      });
  };

  return (
    <section
      aria-labelledby="paypal-title"
      data-testid="paypal"
      className={`mt-6 ${PANEL}`}
    >
      <h2 id="paypal-title" className="font-serif text-h2 font-bold">
        {t('paypal.title')}
      </h2>
      <p className="mt-2 text-sm text-subtle">{t('paypal.sandbox')}</p>
      {order.destinationCountry !== null &&
        order.destinationCountry !== HOME_COUNTRY && (
          <p className="mt-2 text-sm">{t('paypal.shipping')}</p>
        )}
      <div aria-live="polite">
        {busy !== null && (
          <p className="mt-3 text-sm text-subtle">
            {busy === 'opening' ? t('paypal.opening') : t('paypal.checking')}
          </p>
        )}
      </div>
      {problem !== null && (
        <p role="alert" className={`mt-3 ${ALERT}`}>
          {t(problem)}
        </p>
      )}
      {review || waiting ? (
        <>
          {problem === null && busy === null && (
            <p className={`mt-3 ${ALERT}`}>
              {t(review ? 'paypal.review' : 'paypal.pending')}
            </p>
          )}
          {waiting && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={check}
              className={`${SECONDARY} mt-4`}
            >
              {t('paypal.check')}
            </button>
          )}
        </>
      ) : (
        payable && (
          <button
            type="button"
            disabled={busy !== null}
            aria-busy={busy !== null}
            onClick={pay}
            className={`${PRIMARY} mt-4 w-full sm:w-auto sm:min-w-60`}
          >
            {t('paypal.pay', {
              total: formatMoney(
                order.productsTotalFils,
                order.currency,
                locale,
              ),
            })}
          </button>
        )
      )}
    </section>
  );
}
