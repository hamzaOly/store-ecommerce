import { useState } from 'react';
import { staffApi, type FulfilmentStep, type OrderDetail } from './api';
import { Ask } from './Ask';
import { useLabel } from './i18n/labels';
import { useStaffLocale } from './i18n/locale';
import type { StaffKey } from './i18n/messages';
import { useGuarded } from './useGuarded';
import { useStaffLoad } from './useStaffLoad';

const STEPS: {
  step: FulfilmentStep;
  label: StaffKey;
  from: string[];
  delivery?: boolean;
}[] = [
  { step: 'prepared', label: 'actions.prepared', from: ['SALES_REVIEW'] },
  {
    step: 'out',
    label: 'actions.out',
    from: ['READY_FOR_PICKUP', 'READY_FOR_DELIVERY'],
  },
  {
    step: 'delivered',
    label: 'actions.delivered',
    from: ['HANDED_OFF'],
    delivery: true,
  },
];

export function SalesActions({
  order,
  onDone,
  onFail,
}: {
  order: OrderDetail;
  onDone: (message: string) => void;
  onFail: (message: string) => void;
}) {
  const { t } = useStaffLocale();
  const label = useLabel();
  const held = useStaffLoad(
    (signal) => staffApi.permissions(signal),
    'permissions',
  );
  const guard = useGuarded(onFail);
  const [asking, setAsking] = useState<FulfilmentStep | null>(null);
  if (
    held.state.status !== 'ready' ||
    !held.state.data.permissions.includes('fulfilment:update')
  ) {
    return null;
  }
  const steps = STEPS.filter(
    (s) => s.delivery !== true || order.deliveryMethod === 'DELIVERY',
  );
  return (
    <section aria-label={t('actions.title')}>
      <h3>{t('actions.title')}</h3>
      {guard.prompt}
      <ol className="panel steps">
        {steps.map((s) => {
          const enabled =
            order.status === 'OPEN' && s.from.includes(order.fulfillmentStatus);
          return (
            <li key={s.step}>
              <button
                type="button"
                disabled={!enabled || asking !== null}
                onClick={() => setAsking(s.step)}
              >
                {t(s.label)}
              </button>
              {asking === s.step ? (
                <Ask
                  action={t(s.label)}
                  onNo={() => setAsking(null)}
                  onYes={() => {
                    setAsking(null);
                    void guard.run(async () => {
                      const result = await staffApi.fulfil(
                        order.reference,
                        s.step,
                      );
                      onDone(
                        t('actions.stepDone', {
                          status: label(result.fulfillmentStatus),
                        }),
                      );
                    });
                  }}
                />
              ) : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
