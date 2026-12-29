import { useState, type FormEvent } from 'react';
import { CURRENCIES, type Currency } from '../i18n/money';
import { staffApi, type ReportRange } from './api';
import { field } from './form';
import { useLabel } from './i18n/labels';
import { useStaffLocale } from './i18n/locale';
import { useMoney } from './i18n/money';
import { useStaffLoad } from './useStaffLoad';
import { TableScroll } from './TableScroll';

const today = () =>
  new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Amman' });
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

function Revenue({ range }: { range: ReportRange }) {
  const { t } = useStaffLocale();
  const money = useMoney();
  const report = useStaffLoad(
    (signal) => staffApi.revenue(range, signal),
    `revenue:${range.from}:${range.to}:${range.unit}:${range.currency}`,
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
        <table className="figures">
          <thead>
            <tr>
              <th>{t('reports.period')}</th>
              <th className="num">{t('reports.receipts')}</th>
              <th className="num">{t('reports.refunds')}</th>
              <th className="num">{t('reports.expenses')}</th>
              <th className="num">{t('reports.supplierCost')}</th>
              <th className="num">{t('reports.profit')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.period}>
                <td>{row.period}</td>
                <td className="num">
                  {money(row.receiptsFils, range.currency)}
                </td>
                <td className="num">
                  {money(row.refundsFils, range.currency)}
                </td>
                <td className="num">
                  {money(row.expensesFils, range.currency)}
                </td>
                <td className="num">
                  {money(row.supplierCostFils, range.currency)}
                </td>
                <td className="num">{money(row.profitFils, range.currency)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th>{t('common.total')}</th>
              <td className="num">
                {money(totals.receiptsFils, range.currency)}
              </td>
              <td className="num">
                {money(totals.refundsFils, range.currency)}
              </td>
              <td className="num">
                {money(totals.expensesFils, range.currency)}
              </td>
              <td className="num">
                {money(totals.supplierCostFils, range.currency)}
              </td>
              <td className="num">
                {money(totals.profitFils, range.currency)}
              </td>
            </tr>
          </tfoot>
        </table>
      </TableScroll>
      {rows.length === 0 ? (
        <p className="empty">{t('reports.noPostings')}</p>
      ) : null}
      <ul className="notes">
        {notes.map((note) => (
          <li key={note} dir="auto">
            {note}
          </li>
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
            <th className="num">{t('reports.orders')}</th>
            <th className="num">{t('reports.confirmedQty')}</th>
            <th className="num">{t('reports.confirmedCost')}</th>
            <th className="num">{t('reports.receivedQty')}</th>
            <th className="num">{t('reports.unreceivedQty')}</th>
            <th className="num">{t('reports.failedQty')}</th>
          </tr>
        </thead>
        <tbody>
          {report.state.data.items.map((line) => (
            <tr key={line.supplierId}>
              <td>{line.supplierName}</td>
              <td className="num">{line.purchaseOrders}</td>
              <td className="num">{line.confirmedQuantity}</td>
              <td className="num">{money(line.confirmedCostFils, 'JOD')}</td>
              <td className="num">{line.receivedQuantity}</td>
              <td className="num">{line.unreceivedQuantity}</td>
              <td className="num">{line.failedQuantity}</td>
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
            <th className="num">{t('reports.amount')}</th>
            <th>{t('common.status')}</th>
            <th className="num">{t('reports.age')}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id}>
              <td dir="ltr">{item.orderReference}</td>
              <td className="num">{money(item.amountFils, item.currency)}</td>
              <td>
                <span className="pill">{label(item.status)}</span>
              </td>
              <td className="num">{item.ageHours}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}

export function ReportsScreen() {
  const { t } = useStaffLocale();
  const [range, setRange] = useState<ReportRange>({
    from: monthStart(),
    to: today(),
    unit: 'month',
    currency: 'JOD',
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setRange({
      from: field(form, 'from'),
      to: field(form, 'to'),
      unit: field(form, 'unit') === 'day' ? 'day' : 'month',
      currency: field(form, 'currency') as Currency,
    });
  }

  return (
    <section>
      <h2>{t('reports.title')}</h2>
      <form
        className="panel filters"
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
        <label>
          {t('money.currency')}
          <select name="currency" defaultValue={range.currency}>
            {CURRENCIES.map((code) => (
              <option key={code} value={code}>
                {t(`money.${code}`)}
              </option>
            ))}
          </select>
        </label>
        <button type="submit">{t('reports.show')}</button>
      </form>
      <h3>{t('reports.revenue')}</h3>
      <Revenue range={range} />
      <p className="download">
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
