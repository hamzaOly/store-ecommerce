import { useState } from 'react';
import { staffApi, type LateReturn } from './api';
import { Ask } from './Ask';
import { useStaffLocale } from './i18n/locale';
import { useMoney } from './i18n/money';
import { useGuarded } from './useGuarded';
import { useStaffLoad } from './useStaffLoad';
import { TableScroll } from './TableScroll';

function Row({
  item,
  onDone,
  onFail,
}: {
  item: LateReturn;
  onDone: (message: string) => void;
  onFail: (message: string) => void;
}) {
  const { t } = useStaffLocale();
  const money = useMoney();
  const guard = useGuarded(onFail);
  const [asking, setAsking] = useState(false);
  return (
    <tr>
      <td dir="ltr">{item.orderReference}</td>
      <td className="num">{money(item.amountFils, item.currency)}</td>
      <td dir="ltr">{item.walletCode}</td>
      <td dir="ltr">{item.transactionReference}</td>
      <td>
        <button
          type="button"
          disabled={item.returnRequested || asking}
          onClick={() => setAsking(true)}
        >
          {item.returnRequested ? t('late.requested') : t('late.request')}
        </button>
        {guard.prompt}
        {asking ? (
          <Ask
            action={t('late.request')}
            onNo={() => setAsking(false)}
            onYes={() => {
              setAsking(false);
              void guard.run(async () => {
                await staffApi.requestRefund(item.orderReference, {
                  requestKey: `late-${item.verificationId}`,
                  reason: 'LATE_PAYMENT',
                  currency: item.currency,
                  amountFils: item.amountFils,
                });
                onDone(t('late.done'));
              });
            }}
          />
        ) : null}
      </td>
    </tr>
  );
}

export function LateReturns() {
  const { t } = useStaffLocale();
  const held = useStaffLoad(
    (signal) => staffApi.permissions(signal),
    'permissions',
  );
  const allowed =
    held.state.status === 'ready' &&
    held.state.data.permissions.includes('refunds:execute');
  const list = useStaffLoad(
    (signal) =>
      allowed ? staffApi.lateReturns(signal) : Promise.resolve({ items: [] }),
    `late-returns:${String(allowed)}`,
  );
  const [message, setMessage] = useState<string | null>(null);
  if (!allowed || list.state.status !== 'ready') {
    return null;
  }
  const items = list.state.data.items;
  const done = (text: string) => {
    setMessage(text);
    list.reload();
  };
  return (
    <section>
      <h3>{t('late.title')}</h3>
      {message === null ? null : <output>{message}</output>}
      {items.length === 0 ? (
        <p className="empty">{t('late.empty')}</p>
      ) : (
        <>
          <p>{t('late.intro')}</p>
          <TableScroll label={t('late.title')}>
            <table>
              <thead>
                <tr>
                  <th>{t('late.order')}</th>
                  <th>{t('reports.amount')}</th>
                  <th>{t('actions.wallet')}</th>
                  <th>{t('actions.transfer')}</th>
                  <th>
                    <span className="sr">{t('late.request')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <Row
                    key={item.verificationId}
                    item={item}
                    onDone={done}
                    onFail={setMessage}
                  />
                ))}
              </tbody>
            </table>
          </TableScroll>
        </>
      )}
    </section>
  );
}
