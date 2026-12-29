import { useState, type FormEvent } from 'react';
import { whatsappHref } from '../checkout/message';
import { staffApi, type OrderDetail, type PaymentInput } from './api';
import { Ask } from './Ask';
import { expired, useNow } from './Countdown';
import { encode } from './file';
import { field } from './form';
import { useLabel } from './i18n/labels';
import { useStaffLocale } from './i18n/locale';
import { parseMoney } from './money';
import { useGuarded } from './useGuarded';
import { useStaffLoad } from './useStaffLoad';

const PAYABLE = [
  'AWAITING_WALLET_INSTRUCTIONS',
  'AWAITING_TRANSFER',
  'CUSTOMER_CLAIMED_TRANSFER',
  'FINANCE_REVIEW',
  'UNDERPAID',
];
const PAID = ['PAID_VERIFIED', 'OVERPAID'];

type Run = (action: () => Promise<string>) => void;

function Unavailable({ enabled }: { enabled: boolean }) {
  const { t } = useStaffLocale();
  return enabled ? null : <p className="empty">{t('actions.notAllowed')}</p>;
}

function MessageForm({
  order,
  enabled,
  run,
}: {
  order: OrderDetail;
  enabled: boolean;
  run: Run;
}) {
  const { t } = useStaffLocale();
  const [phone, setPhone] = useState('');
  const [asking, setAsking] = useState(false);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAsking(true);
  }
  return (
    <form
      className="panel"
      aria-label={t('actions.message')}
      onSubmit={(e) => submit(e)}
    >
      <fieldset disabled={!enabled || asking}>
        <label>
          {t('actions.senderPhone')}
          <input
            name="phone"
            type="tel"
            dir="ltr"
            required
            maxLength={20}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </label>
        <button type="submit">{t('actions.message')}</button>
      </fieldset>
      <Unavailable enabled={enabled} />
      {asking ? (
        <Ask
          action={t('actions.message')}
          onNo={() => setAsking(false)}
          onYes={() => {
            setAsking(false);
            run(async () => {
              const result = await staffApi.messageReceipt(
                order.reference,
                phone.trim(),
              );
              return result.matched
                ? t('actions.messageMatched')
                : t('actions.messageNotMatched');
            });
          }}
        />
      ) : null}
    </form>
  );
}

function PaymentForm({
  order,
  enabled,
  run,
  onInvalid,
}: {
  order: OrderDetail;
  enabled: boolean;
  run: Run;
  onInvalid: (message: string) => void;
}) {
  const { t, locale } = useStaffLocale();
  const label = useLabel();
  const wallets = useStaffLoad(
    (signal) => staffApi.financeWallets(signal),
    'finance-wallets',
  );
  const [file, setFile] = useState<File | null>(null);
  const [pending, setPending] = useState<Omit<PaymentInput, 'evidence'> | null>(
    null,
  );
  const action =
    order.status === 'CLOSED'
      ? t('actions.latePayment')
      : order.paymentStatus === 'UNDERPAID'
        ? t('actions.settle')
        : t('actions.verify');
  const options =
    wallets.state.status === 'ready'
      ? wallets.state.data.items.filter((w) => w.active && w.code !== 'paypal')
      : [];

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const amount = parseMoney(field(form, 'amount'), order.currency);
    if (amount === null) {
      onInvalid(t('actions.amountInvalid'));
      return;
    }
    const at = new Date(field(form, 'creditedAt'));
    if (Number.isNaN(at.getTime())) {
      onInvalid(t('actions.dateInvalid'));
      return;
    }
    if (file === null || file.size === 0) {
      onInvalid(t('actions.evidenceMissing'));
      return;
    }
    setPending({
      walletCode: field(form, 'wallet'),
      transactionReference: field(form, 'transfer').trim(),
      amountFils: amount,
      creditedAt: at.toISOString(),
    });
  }

  return (
    <form className="panel" aria-label={action} onSubmit={(e) => submit(e)}>
      <fieldset disabled={!enabled || pending !== null}>
        <label>
          {t('actions.wallet')}
          <select name="wallet" required defaultValue="">
            <option value="" disabled>
              {t('actions.chooseWallet')}
            </option>
            {options.map((w) => (
              <option key={w.code} value={w.code}>
                {locale === 'ar' ? w.nameAr : w.nameEn}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('actions.amount', { currency: t(`money.${order.currency}`) })}
          <input name="amount" inputMode="decimal" dir="ltr" required />
        </label>
        <label>
          {t('actions.transfer')}
          <input name="transfer" dir="ltr" required maxLength={128} />
        </label>
        <label>
          {t('actions.creditedAt')}
          <input name="creditedAt" type="datetime-local" dir="ltr" required />
        </label>
        <label>
          {t('actions.evidence')}
          <input
            type="file"
            accept="image/png,image/jpeg"
            required
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </label>
        <button type="submit">{action}</button>
      </fieldset>
      <Unavailable enabled={enabled} />
      {pending === null ? null : (
        <Ask
          action={action}
          onNo={() => setPending(null)}
          onYes={() => {
            const input = pending;
            setPending(null);
            run(async () => {
              const result = await staffApi.verifyPayment(order.reference, {
                ...input,
                evidence: { data: await encode(file as File) },
              });
              return result.replayed
                ? t('actions.alreadyRecorded')
                : t('actions.verified', {
                    status: label(result.payment.paymentStatus),
                  });
            });
          }}
        />
      )}
    </form>
  );
}

function Reject({ order, run }: { order: OrderDetail; run: Run }) {
  const { t } = useStaffLocale();
  const [asking, setAsking] = useState(false);
  const now = useNow(true);
  const enabled =
    order.status === 'OPEN' && expired(order.deadline ?? null, now);
  return (
    <div className="panel">
      <button
        type="button"
        disabled={!enabled || asking}
        onClick={() => setAsking(true)}
      >
        {t('actions.reject')}
      </button>
      {enabled ? null : <p className="empty">{t('actions.rejectWait')}</p>}
      {asking ? (
        <Ask
          action={t('actions.reject')}
          onNo={() => setAsking(false)}
          onYes={() => {
            setAsking(false);
            run(async () => {
              await staffApi.cancelOrder(order.reference, 'UNDERPAID_WINDOW');
              return t('actions.cancelled');
            });
          }}
        />
      ) : null}
    </div>
  );
}

function Handoff({
  order,
  enabled,
  run,
  onFail,
}: {
  order: OrderDetail;
  enabled: boolean;
  run: Run;
  onFail: (message: string) => void;
}) {
  const { t } = useStaffLocale();
  const [asking, setAsking] = useState(false);
  const [message, setMessage] = useState<{
    toE164: string | null;
    text: string;
  } | null>(null);
  const guard = useGuarded(onFail);
  const record = () =>
    run(async () => {
      await staffApi.salesLinkOpened(order.reference);
      return t('actions.handedOff');
    });
  const href =
    message?.toE164 == null ? null : whatsappHref(message.toE164, message.text);
  return (
    <div className="panel">
      <button
        type="button"
        disabled={!enabled || asking}
        onClick={() => setAsking(true)}
      >
        {t('actions.handoff')}
      </button>
      <Unavailable enabled={enabled} />
      {asking ? (
        <Ask
          action={t('actions.handoff')}
          onNo={() => setAsking(false)}
          onYes={() => {
            setAsking(false);
            void guard.run(async () => {
              setMessage(await staffApi.salesMessage(order.reference));
            });
          }}
        />
      ) : null}
      {guard.prompt}
      {message === null ? null : href === null ? (
        <>
          <p>{t('actions.salesNoNumber')}</p>
          <pre dir="auto">{message.text}</pre>
          <button type="button" onClick={record}>
            {t('actions.handoff')}
          </button>
        </>
      ) : (
        <a href={href} target="_blank" rel="noreferrer" onClick={record}>
          {t('actions.openSales')}
        </a>
      )}
    </div>
  );
}

export function FinanceActions({
  order,
  onDone,
  onFail,
}: {
  order: OrderDetail;
  onDone: (message: string) => void;
  onFail: (message: string) => void;
}) {
  const { t } = useStaffLocale();
  const held = useStaffLoad(
    (signal) => staffApi.permissions(signal),
    'permissions',
  );
  const guard = useGuarded(onFail);
  if (held.state.status !== 'ready') {
    return null;
  }
  const granted = held.state.data.permissions;
  const has = (permission: string) => granted.includes(permission);
  const open = order.status === 'OPEN';
  const run: Run = (action) =>
    void guard.run(async () => {
      onDone(await action());
    });
  return (
    <section aria-label={t('actions.title')}>
      <h3>{t('actions.title')}</h3>
      {guard.prompt}
      {has('orders:read_unpaid') ? (
        <MessageForm
          order={order}
          run={run}
          enabled={
            open && order.communicationStatus !== 'MESSAGE_MANUALLY_CONFIRMED'
          }
        />
      ) : null}
      {has('payments:verify') ? (
        <PaymentForm
          order={order}
          run={run}
          onInvalid={onFail}
          enabled={
            (open && PAYABLE.includes(order.paymentStatus)) ||
            order.status === 'CLOSED'
          }
        />
      ) : null}
      {has('payments:verify') && order.paymentStatus === 'UNDERPAID' ? (
        <Reject order={order} run={run} />
      ) : null}
      {has('payments:verify') ? (
        <Handoff
          order={order}
          run={run}
          onFail={onFail}
          enabled={open && PAID.includes(order.paymentStatus)}
        />
      ) : null}
    </section>
  );
}
