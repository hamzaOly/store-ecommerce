import { useCallback, useState, type FormEvent } from 'react';
import {
  staffApi,
  type ExecutionOutcome,
  type Refund,
  type RefundReason,
} from './api';
import { field } from './form';
import { parseKwd, showKwd } from './money';
import { useGuarded } from './useGuarded';
import { useStaffLoad } from './useStaffLoad';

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

function read(file: File): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(new Error('read'));
    reader.readAsArrayBuffer(file);
  });
}

async function encode(file: File): Promise<string> {
  const bytes = new Uint8Array(await read(file));
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(text);
}

function RequestForm({
  onDone,
  onError,
}: {
  onDone: () => void;
  onError: (message: string) => void;
}) {
  const [reason, setReason] = useState<RefundReason>('PAYMENT_ERROR');
  const [key, setKey] = useState(() => globalThis.crypto.randomUUID());
  const guard = useGuarded(onError);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const reference = field(form, 'reference').trim().toUpperCase();
    const shortage = reason === 'SUPPLIER_SHORTAGE';
    const amount = parseKwd(field(form, 'amount'));
    if (!shortage && amount === null) {
      onError('Enter the amount as KWD with up to three decimals.');
      return;
    }
    void guard.run(async () => {
      await staffApi.requestRefund(reference, {
        requestKey: key,
        reason,
        ...(shortage || amount === null ? {} : { amountFils: amount }),
      });
      setKey(globalThis.crypto.randomUUID());
      onDone();
    });
  }

  return (
    <>
      <form
        className="panel"
        aria-label="Request a refund"
        onSubmit={(e) => submit(e)}
      >
        <label>
          Order reference
          <input name="reference" required maxLength={32} />
        </label>
        <label>
          Reason
          <select
            name="reason"
            value={reason}
            onChange={(e) => setReason(e.target.value as RefundReason)}
          >
            {REASONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>
        {reason === 'SUPPLIER_SHORTAGE' ? (
          <p>The amount is worked out from the supplier failures.</p>
        ) : (
          <label>
            Amount (KWD)
            <input name="amount" inputMode="decimal" />
          </label>
        )}
        <button type="submit">Request refund</button>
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
        className="panel"
        aria-label={`Record transfer for ${refund.orderReference}`}
        onSubmit={(e) => submit(e)}
      >
        <label>
          Result
          <select name="outcome">
            {options.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        </label>
        <label>
          Wallet code
          <input name="wallet" maxLength={64} />
        </label>
        <label>
          Transfer reference
          <input name="reference" maxLength={128} />
        </label>
        <label>
          Proof image
          <input
            type="file"
            accept="image/png,image/jpeg"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </label>
        <button type="submit">Save result</button>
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
        <td>{refund.orderReference}</td>
        <td>{showKwd(refund.amountFils)}</td>
        <td>{refund.reason}</td>
        <td>{refund.status}</td>
        <td>
          {refund.status === 'REQUESTED' ? (
            <button type="button" onClick={() => approve('finance')}>
              Approve as Finance
            </button>
          ) : null}
          {refund.status === 'OWNER_APPROVAL_REQUIRED' ? (
            <button type="button" onClick={() => approve('owner')}>
              Approve as Owner
            </button>
          ) : null}
          {canRecord ? (
            <button type="button" onClick={() => setRecording(!recording)}>
              Record transfer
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
      <h2>Refunds</h2>
      <RequestForm onDone={changed} onError={fail} />
      {message === null ? null : <p role="alert">{message}</p>}
      <label>
        Status
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setOffset(0);
          }}
        >
          <option value="">All</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </label>
      {list.state.status === 'loading' ? <output>Loading</output> : null}
      {list.state.status === 'error' ? (
        <p role="alert">
          {list.state.code === 403
            ? 'You do not have permission to see refunds.'
            : 'Could not load the refunds.'}{' '}
          <button type="button" onClick={list.reload}>
            Retry
          </button>
        </p>
      ) : null}
      {list.state.status === 'ready' ? (
        <>
          <table>
            <thead>
              <tr>
                <th>Order</th>
                <th>Amount</th>
                <th>Reason</th>
                <th>Status</th>
                <th>
                  <span className="sr">Actions</span>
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
          {list.state.data.items.length === 0 ? <p>No refunds.</p> : null}
          <div className="row">
            <button
              type="button"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - PAGE))}
            >
              Previous
            </button>
            <span>{list.state.data.total} refunds</span>
            <button
              type="button"
              disabled={offset + PAGE >= list.state.data.total}
              onClick={() => setOffset(offset + PAGE)}
            >
              Next
            </button>
          </div>
        </>
      ) : null}
    </section>
  );
}
