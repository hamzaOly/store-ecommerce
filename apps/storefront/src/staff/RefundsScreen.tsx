import { useCallback, useState, type FormEvent } from 'react';
import {
  staffApi,
  type ExecutionOutcome,
  type Refund,
  type RefundReason,
} from './api';
import { encode } from './file';
import { field } from './form';
import { useLabel } from './i18n/labels';
import { useStaffLocale } from './i18n/locale';
import { useMoney } from './i18n/money';
import { CURRENCIES, type Currency } from '../i18n/money';
import { parseMoney } from './money';
import { useGuarded } from './useGuarded';
import { useStaffLoad } from './useStaffLoad';
import { TableScroll } from './TableScroll';

const PAGE = 20;
const REASONS: RefundReason[] = [
  'OVERPAYMENT',
  'LATE_PAYMENT',
  'CANCELLED_ORDER',
  'SUPPLIER_SHORTAGE',
  'FAILED_DELIVERY',
  'PAYMENT_ERROR',
  'LEGAL_REMEDY',
];
const STATUSES = [
  'REQUESTED',
  'APPROVED_FINANCE',
  'OWNER_APPROVAL_REQUIRED',
  'APPROVED_OWNER',
  'TRANSFER_SENT',
  'VERIFIED_COMPLETE',
  'UNKNOWN',
  'FAILED',
];

function outcomesFor(status: string): ExecutionOutcome[] {
  if (status === 'APPROVED_FINANCE' || status === 'APPROVED_OWNER') {
    return ['TRANSFER_SENT', 'UNKNOWN', 'FAILED'];
  }
  if (status === 'TRANSFER_SENT') {
    return ['VERIFIED_COMPLETE', 'UNKNOWN', 'FAILED'];
  }
  if (status === 'UNKNOWN') {
    return ['VERIFIED_COMPLETE', 'FAILED'];
  }
  return [];
}

function RequestForm({
  onDone,
  onError,
}: {
  onDone: () => void;
  onError: (message: string) => void;
}) {
  const { t } = useStaffLocale();
  const label = useLabel();
  const [reason, setReason] = useState<RefundReason>('PAYMENT_ERROR');
  const [currency, setCurrency] = useState<Currency>('JOD');
  const [key, setKey] = useState(() => globalThis.crypto.randomUUID());
  const guard = useGuarded(onError);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const reference = field(form, 'reference').trim().toUpperCase();
    const shortage = reason === 'SUPPLIER_SHORTAGE';
    const amount = parseMoney(field(form, 'amount'), currency);
    if (!shortage && amount === null) {
      onError(t('refunds.amountInvalid'));
      return;
    }
    void guard.run(async () => {
      await staffApi.requestRefund(reference, {
        requestKey: key,
        reason,
        currency,
        ...(shortage || amount === null ? {} : { amountFils: amount }),
      });
      setKey(globalThis.crypto.randomUUID());
      onDone();
    });
  }

  return (
    <>
      <form
        className="panel filters"
        aria-label={t('refunds.requestForm')}
        onSubmit={(e) => submit(e)}
      >
        <label>
          {t('refunds.orderReference')}
          <input name="reference" required maxLength={32} />
        </label>
        <label>
          {t('refunds.currency')}
          <select
            value={currency}
            onChange={(e) => setCurrency(e.target.value as Currency)}
          >
            {CURRENCIES.map((code) => (
              <option key={code} value={code}>
                {t(`money.${code}`)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('refunds.reason')}
          <select
            name="reason"
            value={reason}
            onChange={(e) => setReason(e.target.value as RefundReason)}
          >
            {REASONS.map((r) => (
              <option key={r} value={r}>
                {label(r)}
              </option>
            ))}
          </select>
        </label>
        {reason === 'SUPPLIER_SHORTAGE' ? (
          <p>{t('refunds.shortage')}</p>
        ) : (
          <label>
            {t('refunds.amount')}
            <input name="amount" inputMode="decimal" />
          </label>
        )}
        <button type="submit">{t('refunds.request')}</button>
      </form>
      {guard.prompt}
    </>
  );
}

function Execute({
  refund,
  onDone,
  onError,
}: {
  refund: Refund;
  onDone: () => void;
  onError: (message: string) => void;
}) {
  const { t } = useStaffLocale();
  const label = useLabel();
  const guard = useGuarded(onError);
  const [file, setFile] = useState<File | null>(null);
  const options = outcomesFor(refund.status);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const outcome = field(form, 'outcome') as ExecutionOutcome;
    const wallet = field(form, 'wallet').trim();
    const reference = field(form, 'reference').trim();
    void guard.run(async () => {
      const body: Parameters<typeof staffApi.executeRefund>[1] = { outcome };
      if (wallet !== '') {
        body.walletCode = wallet;
      }
      if (reference !== '') {
        body.outboundReference = reference;
      }
      if (file !== null && file.size > 0) {
        body.proof = { data: await encode(file) };
      }
      await staffApi.executeRefund(refund.id, body);
      onDone();
    });
  }

  return (
    <>
      <form
        className="panel filters"
        aria-label={t('refunds.recordForm', {
          reference: refund.orderReference,
        })}
        onSubmit={(e) => submit(e)}
      >
        <label>
          {t('refunds.result')}
          <select name="outcome">
            {options.map((o) => (
              <option key={o} value={o}>
                {label(o)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('refunds.wallet')}
          <input name="wallet" maxLength={64} />
        </label>
        <label>
          {t('refunds.transferReference')}
          <input name="reference" maxLength={128} />
        </label>
        <label>
          {t('refunds.proof')}
          <input
            type="file"
            accept="image/png,image/jpeg"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </label>
        <button type="submit">{t('refunds.saveResult')}</button>
      </form>
      {guard.prompt}
    </>
  );
}

function Row({
  refund,
  onChanged,
  onError,
}: {
  refund: Refund;
  onChanged: () => void;
  onError: (message: string) => void;
}) {
  const { t } = useStaffLocale();
  const label = useLabel();
  const money = useMoney();
  const [recording, setRecording] = useState(false);
  const guard = useGuarded(onError);
  const approve = (kind: 'finance' | 'owner') =>
    void guard.run(async () => {
      await staffApi.approveRefund(refund.id, kind);
      onChanged();
    });
  const canRecord = outcomesFor(refund.status).length > 0;
  return (
    <>
      <tr>
        <td dir="ltr">{refund.orderReference}</td>
        <td className="num">{money(refund.amountFils, refund.currency)}</td>
        <td>{label(refund.reason)}</td>
        <td>
          <span className="pill">{label(refund.status)}</span>
        </td>
        <td className="actions">
          {refund.status === 'REQUESTED' ? (
            <button type="button" onClick={() => approve('finance')}>
              {t('refunds.approveFinance')}
            </button>
          ) : null}
          {refund.status === 'OWNER_APPROVAL_REQUIRED' ? (
            <button type="button" onClick={() => approve('owner')}>
              {t('refunds.approveOwner')}
            </button>
          ) : null}
          {canRecord ? (
            <button type="button" onClick={() => setRecording(!recording)}>
              {t('refunds.record')}
            </button>
          ) : null}
        </td>
      </tr>
      {recording && canRecord ? (
        <tr>
          <td colSpan={5}>
            <Execute
              refund={refund}
              onError={onError}
              onDone={() => {
                setRecording(false);
                onChanged();
              }}
            />
          </td>
        </tr>
      ) : null}
      {guard.prompt === null ? null : (
        <tr>
          <td colSpan={5}>{guard.prompt}</td>
        </tr>
      )}
    </>
  );
}

export function RefundsScreen() {
  const { t } = useStaffLocale();
  const label = useLabel();
  const [status, setStatus] = useState('');
  const [offset, setOffset] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const list = useStaffLoad(
    (signal) => staffApi.refunds(status, offset, signal),
    `refunds:${status}:${String(offset)}`,
  );
  const fail = useCallback((text: string) => setMessage(text), []);
  const changed = () => {
    setMessage(null);
    list.reload();
  };

  return (
    <section>
      <h2>{t('refunds.title')}</h2>
      <RequestForm onDone={changed} onError={fail} />
      {message === null ? null : <p role="alert">{message}</p>}
      <label className="filter">
        {t('common.status')}
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setOffset(0);
          }}
        >
          <option value="">{t('common.all')}</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {label(s)}
            </option>
          ))}
        </select>
      </label>
      {list.state.status === 'loading' ? (
        <output>{t('common.loading')}</output>
      ) : null}
      {list.state.status === 'error' ? (
        <p role="alert">
          {list.state.code === 403
            ? t('refunds.forbidden')
            : t('refunds.error')}{' '}
          <button type="button" onClick={list.reload}>
            {t('common.retry')}
          </button>
        </p>
      ) : null}
      {list.state.status === 'ready' ? (
        <>
          <TableScroll label={t('refunds.title')}>
            <table className="refund-list">
              <thead>
                <tr>
                  <th>{t('refunds.order')}</th>
                  <th className="num">{t('refunds.amountCol')}</th>
                  <th>{t('refunds.reasonCol')}</th>
                  <th>{t('common.status')}</th>
                  <th>
                    <span className="sr">{t('common.actions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.state.data.items.map((refund) => (
                  <Row
                    key={refund.id}
                    refund={refund}
                    onChanged={changed}
                    onError={fail}
                  />
                ))}
              </tbody>
            </table>
          </TableScroll>
          {list.state.data.items.length === 0 ? (
            <p className="empty">{t('refunds.empty')}</p>
          ) : null}
          <div className="row pager">
            <button
              type="button"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - PAGE))}
            >
              {t('common.previous')}
            </button>
            <span>{t('refunds.count', { count: list.state.data.total })}</span>
            <button
              type="button"
              disabled={offset + PAGE >= list.state.data.total}
              onClick={() => setOffset(offset + PAGE)}
            >
              {t('common.next')}
            </button>
          </div>
        </>
      ) : null}
    </section>
  );
}
