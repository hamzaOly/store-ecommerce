import { useState } from 'react';
import { staffApi, type QueueKind } from './api';
import { countryName } from '../checkout/countries';
import { Back } from './Back';
import { ContactCard } from './ContactCard';
import { Countdown } from './Countdown';
import { FinanceActions } from './FinanceActions';
import { LateReturns } from './LateReturns';
import { SalesActions } from './SalesActions';
import { useStaffLocale } from './i18n/locale';
import { useLabel } from './i18n/labels';
import { useMoney } from './i18n/money';
import { useStaffLoad } from './useStaffLoad';
import { TableScroll } from './TableScroll';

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
  const { t, locale } = useStaffLocale();
  const label = useLabel();
  const money = useMoney();
  const [notice, setNotice] = useState<string | null>(null);
  const detail = useStaffLoad(
    (signal) => staffApi.order(kind, reference, signal),
    `order:${kind}:${reference}`,
  );
  const after = (message: string) => {
    setNotice(message);
    detail.reload();
  };
  if (detail.state.status === 'loading') {
    return <output>{t('common.loading')}</output>;
  }
  if (detail.state.status === 'error') {
    return (
      <p role="alert">
        {detail.state.code === 403
          ? t('orders.detailForbidden')
          : t('orders.detailError')}{' '}
        <button type="button" onClick={onBack}>
          {t('common.back')}
        </button>
      </p>
    );
  }
  const order = detail.state.data;
  return (
    <section>
      <div className="page-head">
        <Back label={t('orders.backToList')} onClick={onBack} />
        <h2 dir="ltr">{order.reference}</h2>
      </div>
      {notice === null ? null : <output>{notice}</output>}
      <div className="order-layout">
        <div>
          <dl>
            <dt>{t('orders.order')}</dt>
            <dd>
              <span className="pill">{label(order.status)}</span>
            </dd>
            <dt>{t('orders.message')}</dt>
            <dd>
              <span className="pill">{label(order.communicationStatus)}</span>
            </dd>
            <dt>{t('orders.payment')}</dt>
            <dd>
              <span className="pill">{label(order.paymentStatus)}</span>
            </dd>
            <dt>{t('orders.fulfillment')}</dt>
            <dd>
              <span className="pill">{label(order.fulfillmentStatus)}</span>
            </dd>
            <dt>{t('orders.delivery')}</dt>
            <dd>
              {label(order.deliveryMethod)}
              {order.destinationCountry === null
                ? null
                : ` · ${countryName(order.destinationCountry, locale)}`}
            </dd>
            <dt>{t('orders.holds')}</dt>
            <dd>{order.holds}</dd>
            <dt>{t('common.total')}</dt>
            <dd className="num">
              {money(order.productsTotalFils, order.currency)}
            </dd>
            {kind === 'finance' ? (
              <>
                <dt>{t('actions.timeLeft')}</dt>
                <dd>
                  <Countdown deadline={order.deadline} />
                </dd>
              </>
            ) : null}
          </dl>
          <TableScroll label={t('orders.items')}>
            <table>
              <thead>
                <tr>
                  <th>{t('orders.sku')}</th>
                  <th>{t('orders.name')}</th>
                  <th>{t('orders.qty')}</th>
                  <th>{t('orders.lineTotal')}</th>
                </tr>
              </thead>
              <tbody>
                {order.items.map((line) => (
                  <tr key={line.sku}>
                    <td dir="ltr">{line.sku}</td>
                    <td>{line.nameEn}</td>
                    <td className="num">{line.quantity}</td>
                    <td className="num">
                      {money(line.lineTotalFils, order.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </div>
        <div>
          <ContactCard reference={order.reference} />
          {kind === 'finance' ? (
            <FinanceActions order={order} onDone={after} onFail={after} />
          ) : (
            <SalesActions order={order} onDone={after} onFail={after} />
          )}
        </div>
      </div>
    </section>
  );
}

export function OrdersScreen({ kind }: { kind: QueueKind }) {
  const { t } = useStaffLocale();
  const label = useLabel();
  const money = useMoney();
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const list = useStaffLoad(
    (signal) => staffApi.orders(kind, offset, signal),
    `orders:${kind}:${offset}`,
  );

  if (open !== null) {
    return <Detail kind={kind} reference={open} onBack={() => setOpen(null)} />;
  }
  if (list.state.status === 'loading') {
    return <output>{t('common.loading')}</output>;
  }
  if (list.state.status === 'error') {
    return (
      <p role="alert">
        {list.state.code === 403 ? t('orders.forbidden') : t('orders.error')}{' '}
        <button type="button" onClick={list.reload}>
          {t('common.retry')}
        </button>
      </p>
    );
  }
  const page = list.state.data;
  return (
    <section>
      <h2>{t(kind === 'finance' ? 'tab.finance' : 'tab.sales')}</h2>
      {kind === 'finance' ? <LateReturns /> : null}
      <TableScroll label={t(kind === 'finance' ? 'tab.finance' : 'tab.sales')}>
        <table>
          <thead>
            <tr>
              <th>{t('orders.reference')}</th>
              <th>{t('orders.order')}</th>
              <th>{t('orders.payment')}</th>
              <th>{t('common.total')}</th>
              {kind === 'finance' ? <th>{t('actions.timeLeft')}</th> : null}
              <th>
                <span className="sr">{t('common.open')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {page.items.map((row) => (
              <tr key={row.reference}>
                <td dir="ltr">{row.reference}</td>
                <td>
                  <span className="pill">{label(row.status)}</span>
                </td>
                <td>
                  <span className="pill">{label(row.paymentStatus)}</span>
                </td>
                <td className="num">
                  {money(row.productsTotalFils, row.currency)}
                </td>
                {kind === 'finance' ? (
                  <td>
                    <Countdown deadline={row.deadline} />
                  </td>
                ) : null}
                <td>
                  <button
                    type="button"
                    aria-label={t('orders.open', { reference: row.reference })}
                    onClick={() => setOpen(row.reference)}
                  >
                    {t('common.open')}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
      {page.items.length === 0 ? (
        <p className="empty">
          {t(kind === 'finance' ? 'orders.emptyFinance' : 'orders.emptySales')}
        </p>
      ) : null}
      <div className="row pager">
        <button
          type="button"
          disabled={offset === 0}
          onClick={() => setOffset(Math.max(0, offset - PAGE))}
        >
          {t('common.previous')}
        </button>
        <span>{t('orders.count', { count: page.total })}</span>
        <button
          type="button"
          disabled={offset + PAGE >= page.total}
          onClick={() => setOffset(offset + PAGE)}
        >
          {t('common.next')}
        </button>
      </div>
    </section>
  );
}
