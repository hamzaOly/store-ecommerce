import { useState, type FormEvent } from 'react';
import { staffApi } from './api';
import { field } from './form';
import { showKwd } from './money';
import { useStaffLoad } from './useStaffLoad';

const today = () =>
  new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuwait' });
const monthStart = () => `${today().slice(0, 8)}01`;

function Failed({ code, reload }: { code: number; reload: () => void }) {
  return (
    <p role="alert">
      {code === 403
        ? 'You do not have permission to see the reports.'
        : 'Could not load the report.'}{' '}
      <button type="button" onClick={reload}>
        Retry
      </button>
    </p>
  );
}

function Revenue({
  range,
}: {
  range: { from: string; to: string; unit: 'day' | 'month' };
}) {
  const report = useStaffLoad(
    (signal) => staffApi.revenue(range, signal),
    `revenue:${range.from}:${range.to}:${range.unit}`,
  );
  if (report.state.status === 'loading') {
    return <output>Loading</output>;
  }
  if (report.state.status === 'error') {
    return <Failed code={report.state.code} reload={report.reload} />;
  }
  const { rows, totals, notes } = report.state.data;
  return (
    <>
      <table>
        <thead>
          <tr>
            <th>Period</th>
            <th>Receipts</th>
            <th>Refunds</th>
            <th>Expenses</th>
            <th>Supplier cost</th>
            <th>Profit</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.period}>
              <td>{row.period}</td>
              <td>{showKwd(row.receiptsFils)}</td>
              <td>{showKwd(row.refundsFils)}</td>
              <td>{showKwd(row.expensesFils)}</td>
              <td>{showKwd(row.supplierCostFils)}</td>
              <td>{showKwd(row.profitFils)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th>Total</th>
            <td>{showKwd(totals.receiptsFils)}</td>
            <td>{showKwd(totals.refundsFils)}</td>
            <td>{showKwd(totals.expensesFils)}</td>
            <td>{showKwd(totals.supplierCostFils)}</td>
            <td>{showKwd(totals.profitFils)}</td>
          </tr>
        </tfoot>
      </table>
      {rows.length === 0 ? <p>No postings in this period.</p> : null}
      <ul>
        {notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
      </ul>
    </>
  );
}

function Suppliers() {
  const report = useStaffLoad(
    (signal) => staffApi.supplierReport(signal),
    'suppliers',
  );
  if (report.state.status === 'loading') {
    return <output>Loading</output>;
  }
  if (report.state.status === 'error') {
    return <Failed code={report.state.code} reload={report.reload} />;
  }
  return (
    <table>
      <thead>
        <tr>
          <th>Supplier</th>
          <th>Orders</th>
          <th>Confirmed qty</th>
          <th>Confirmed cost</th>
          <th>Received qty</th>
          <th>Unreceived qty</th>
          <th>Failed qty</th>
        </tr>
      </thead>
      <tbody>
        {report.state.data.items.map((line) => (
          <tr key={line.supplierId}>
            <td>{line.supplierName}</td>
            <td>{line.purchaseOrders}</td>
            <td>{line.confirmedQuantity}</td>
            <td>{showKwd(line.confirmedCostFils)}</td>
            <td>{line.receivedQuantity}</td>
            <td>{line.unreceivedQuantity}</td>
            <td>{line.failedQuantity}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function OpenRefunds() {
  const report = useStaffLoad(
    (signal) => staffApi.openRefunds(signal),
    'open-refunds',
  );
  if (report.state.status === 'loading') {
    return <output>Loading</output>;
  }
  if (report.state.status === 'error') {
    return <Failed code={report.state.code} reload={report.reload} />;
  }
  const { items } = report.state.data;
  return items.length === 0 ? (
    <p>No open refunds.</p>
  ) : (
    <table>
      <thead>
        <tr>
          <th>Order</th>
          <th>Amount</th>
          <th>Status</th>
          <th>Age (hours)</th>
        </tr>
      </thead>
      <tbody>
        {items.map((item) => (
          <tr key={item.id}>
            <td>{item.orderReference}</td>
            <td>{showKwd(item.amountFils)}</td>
            <td>{item.status}</td>
            <td>{item.ageHours}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function ReportsScreen() {
  const [range, setRange] = useState<{
    from: string;
    to: string;
    unit: 'day' | 'month';
  }>({ from: monthStart(), to: today(), unit: 'month' });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setRange({
      from: field(form, 'from'),
      to: field(form, 'to'),
      unit: field(form, 'unit') === 'day' ? 'day' : 'month',
    });
  }

  return (
    <section>
      <h2>Reports</h2>
      <form
        className="panel"
        aria-label="Report period"
        onSubmit={(e) => submit(e)}
      >
        <label>
          From
          <input name="from" type="date" defaultValue={range.from} required />
        </label>
        <label>
          To
          <input name="to" type="date" defaultValue={range.to} required />
        </label>
        <label>
          Group by
          <select name="unit" defaultValue={range.unit}>
            <option value="month">Month</option>
            <option value="day">Day</option>
          </select>
        </label>
        <button type="submit">Show</button>
      </form>
      <h3>Revenue and profit</h3>
      <Revenue range={range} />
      <p>
        <a href={staffApi.postingsUrl(range.from, range.to)}>
          Download postings (CSV)
        </a>
      </p>
      <h3>Open refunds</h3>
      <OpenRefunds />
      <h3>Supplier reconciliation</h3>
      <Suppliers />
    </section>
  );
}
