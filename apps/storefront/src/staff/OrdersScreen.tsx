import { useState } from 'react';
import { staffApi, type QueueKind } from './api';
import { showKwd } from './money';
import { useStaffLoad } from './useStaffLoad';

const PAGE = 20;

function Detail({
  kind,
  reference,
  onBack,
}: {
  kind: QueueKind;
  reference: string;
  onBack: () => void;
}) {
  const detail = useStaffLoad(
    (signal) => staffApi.order(kind, reference, signal),
    `order:${kind}:${reference}`,
  );
  if (detail.state.status === 'loading') {
    return <output>Loading</output>;
  }
  if (detail.state.status === 'error') {
    return (
      <p role="alert">
        {detail.state.code === 403
          ? 'You do not have permission to see this order.'
          : 'Could not load the order.'}{' '}
        <button type="button" onClick={onBack}>
          Back
        </button>
      </p>
    );
  }
  const order = detail.state.data;
  return (
    <section>
      <button type="button" onClick={onBack}>
        Back to orders
      </button>
      <h2>{order.reference}</h2>
      <dl>
        <dt>Order</dt>
        <dd>{order.status}</dd>
        <dt>Message</dt>
        <dd>{order.communicationStatus}</dd>
        <dt>Payment</dt>
        <dd>{order.paymentStatus}</dd>
        <dt>Fulfillment</dt>
        <dd>{order.fulfillmentStatus}</dd>
        <dt>Delivery</dt>
        <dd>{order.deliveryMethod}</dd>
        <dt>Stock holds</dt>
        <dd>{order.holds}</dd>
        <dt>Total</dt>
        <dd>{showKwd(order.productsTotalFils)}</dd>
      </dl>
      <table>
        <thead>
          <tr>
            <th>SKU</th>
            <th>Name</th>
            <th>Qty</th>
            <th>Line total</th>
          </tr>
        </thead>
        <tbody>
          {order.items.map((line) => (
            <tr key={line.sku}>
              <td>{line.sku}</td>
              <td>{line.nameEn}</td>
              <td>{line.quantity}</td>
              <td>{showKwd(line.lineTotalFils)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function OrdersScreen({ kind }: { kind: QueueKind }) {
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const list = useStaffLoad(
    (signal) => staffApi.orders(kind, offset, signal),
    `orders:${kind}:${offset}`,
  );
  const title = kind === 'finance' ? 'Finance inbox' : 'Sales queue';

  if (open !== null) {
    return <Detail kind={kind} reference={open} onBack={() => setOpen(null)} />;
  }
  if (list.state.status === 'loading') {
    return <output>Loading</output>;
  }
  if (list.state.status === 'error') {
    return (
      <p role="alert">
        {list.state.code === 403
          ? 'You do not have permission to see this list.'
          : 'Could not load the orders.'}{' '}
        <button type="button" onClick={list.reload}>
          Retry
        </button>
      </p>
    );
  }
  const page = list.state.data;
  return (
    <section>
      <h2>{title}</h2>
      <table>
        <thead>
          <tr>
            <th>Reference</th>
            <th>Order</th>
            <th>Payment</th>
            <th>Total</th>
            <th>
              <span className="sr">Open</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {page.items.map((row) => (
            <tr key={row.reference}>
              <td>{row.reference}</td>
              <td>{row.status}</td>
              <td>{row.paymentStatus}</td>
              <td>{showKwd(row.productsTotalFils)}</td>
              <td>
                <button
                  type="button"
                  aria-label={`Open ${row.reference}`}
                  onClick={() => setOpen(row.reference)}
                >
                  Open
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {page.items.length === 0 ? <p>No orders.</p> : null}
      <div className="row">
        <button
          type="button"
          disabled={offset === 0}
          onClick={() => setOffset(Math.max(0, offset - PAGE))}
        >
          Previous
        </button>
        <span>{page.total} orders</span>
        <button
          type="button"
          disabled={offset + PAGE >= page.total}
          onClick={() => setOffset(offset + PAGE)}
        >
          Next
        </button>
      </div>
    </section>
  );
}
