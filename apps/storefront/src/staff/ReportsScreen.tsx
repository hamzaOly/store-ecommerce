import { useState, type FormEvent } from 'react';
import { staffApi } from './api';
import { field } from './form';
import { useLabel } from './i18n/labels';
import { useStaffLocale } from './i18n/locale';
import { useMoney } from './i18n/money';
import { useStaffLoad } from './useStaffLoad';
import { TableScroll } from './TableScroll';

const today = () =>
  new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuwait' });
const monthStart = () => `${today().slice(0, 8)}01`;

function Failed({ code, reload }: { code: number; reload: () => void }) {
  const { t } = useStaffLocale();
  return (
    <p role="alert">
      {code === 403 ? t('reports.forbidden') : t('reports.error')}{' '}
      <button type="button" onClick={reload}>
        {t('common.retry')}
      </button>
    </p>
  );
}

function Revenue({
  range,
}: {
  range: { from: string; to: string; unit: 'day' | 'month' };
}) {
  const { t } = useStaffLocale();
  const money = useMoney();
  const report = useStaffLoad(
    (signal) => staffApi.revenue(range, signal),
    `revenue:${range.from}:${range.to}:${range.unit}`,
  );
  if (report.state.status === 'loading') {
    return <output>{t('common.loading')}</output>;
  }
  if (report.state.status === 'error') {
    return <Failed code={report.state.code} reload={report.reload} />;
  }
  const { rows, totals, notes } = report.state.data;
  return (
    <>
      <TableScroll label={t('reports.revenue')}>
        <table>
          <thead>
            <tr>
              <th>{t('reports.period')}</th>
              <th>{t('reports.receipts')}</th>
              <th>{t('reports.refunds')}</th>
              <th>{t('reports.expenses')}</th>
              <th>{t('reports.supplierCost')}</th>
              <th>{t('reports.profit')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.period}>
                <td>{row.period}</td>
                <td>{money(row.receiptsFils)}</td>
                <td>{money(row.refundsFils)}</td>
                <td>{money(row.expensesFils)}</td>
                <td>{money(row.supplierCostFils)}</td>
                <td>{money(row.profitFils)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th>{t('common.total')}</th>
              <td>{money(totals.receiptsFils)}</td>
              <td>{money(totals.refundsFils)}</td>
              <td>{money(totals.expensesFils)}</td>
              <td>{money(totals.supplierCostFils)}</td>
              <td>{money(totals.profitFils)}</td>
            </tr>
          </tfoot>
        </table>
      </TableScroll>
      {rows.length === 0 ? (
        <p className="empty">{t('reports.noPostings')}</p>
      ) : null}
      <ul>
        {notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
      </ul>
    </>
  );
}

function Suppliers() {
  const { t } = useStaffLocale();
  const money = useMoney();
  const report = useStaffLoad(
    (signal) => staffApi.supplierReport(signal),
    'suppliers',
  );
  if (report.state.status === 'loading') {
    return <output>{t('common.loading')}</output>;
  }
  if (report.state.status === 'error') {
    return <Failed code={report.state.code} reload={report.reload} />;
  }
  return (
    <TableScroll label={t('reports.suppliers')}>
      <table>
        <thead>
          <tr>
            <th>{t('reports.supplier')}</th>
            <th>{t('reports.orders')}</th>
            <th>{t('reports.confirmedQty')}</th>
            <th>{t('reports.confirmedCost')}</th>
            <th>{t('reports.receivedQty')}</th>
            <th>{t('reports.unreceivedQty')}</th>
            <th>{t('reports.failedQty')}</th>
          </tr>
        </thead>
        <tbody>
          {report.state.data.items.map((line) => (
            <tr key={line.supplierId}>
              <td>{line.supplierName}</td>
              <td>{line.purchaseOrders}</td>
              <td>{line.confirmedQuantity}</td>
              <td>{money(line.confirmedCostFils)}</td>
              <td>{line.receivedQuantity}</td>
              <td>{line.unreceivedQuantity}</td>
              <td>{line.failedQuantity}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}

function OpenRefunds() {
  const { t } = useStaffLocale();
  const label = useLabel();
  const money = useMoney();
  const report = useStaffLoad(
    (signal) => staffApi.openRefunds(signal),
    'open-refunds',
  );
  if (report.state.status === 'loading') {
    return <output>{t('common.loading')}</output>;
  }
  if (report.state.status === 'error') {
    return <Failed code={report.state.code} reload={report.reload} />;
  }
  const { items } = report.state.data;
  return items.length === 0 ? (
    <p className="empty">{t('reports.noOpenRefunds')}</p>
  ) : (
    <TableScroll label={t('reports.openRefunds')}>
      <table>
        <thead>
          <tr>
            <th>{t('reports.order')}</th>
            <th>{t('reports.amount')}</th>
            <th>{t('common.status')}</th>
            <th>{t('reports.age')}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id}>
              <td>{item.orderReference}</td>
              <td>{money(item.amountFils)}</td>
              <td>
                <span className="pill">{label(item.status)}</span>
              </td>
              <td>{item.ageHours}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}

export function ReportsScreen() {
  const { t } = useStaffLocale();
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
      <h2>{t('reports.title')}</h2>
      <form
        className="panel"
        aria-label={t('reports.periodForm')}
        onSubmit={(e) => submit(e)}
      >
        <label>
          {t('reports.from')}
          <input name="from" type="date" defaultValue={range.from} required />
        </label>
        <label>
          {t('reports.to')}
          <input name="to" type="date" defaultValue={range.to} required />
        </label>
        <label>
          {t('reports.groupBy')}
          <select name="unit" defaultValue={range.unit}>
            <option value="month">{t('reports.month')}</option>
            <option value="day">{t('reports.day')}</option>
          </select>
        </label>
        <button type="submit">{t('reports.show')}</button>
      </form>
      <h3>{t('reports.revenue')}</h3>
      <Revenue range={range} />
      <p>
        <a href={staffApi.postingsUrl(range.from, range.to)}>
          {t('reports.csv')}
        </a>
      </p>
      <h3>{t('reports.openRefunds')}</h3>
      <OpenRefunds />
      <h3>{t('reports.suppliers')}</h3>
      <Suppliers />
    </section>
  );
}
