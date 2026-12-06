import { useEffect, useState } from 'react';
import type { Deadline } from './api';
import { useStaffLocale } from './i18n/locale';

function clock(ms: number): string {
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return `${String(h)}:${two(m)}:${two(s)}`;
}

export function expired(deadline: Deadline, now = Date.now()): boolean {
  return deadline !== null && Date.parse(deadline.at) <= now;
}

export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) {
      return undefined;
    }
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

export function Countdown({ deadline }: { deadline: Deadline | undefined }) {
  const { t } = useStaffLocale();
  const now = useNow(deadline !== undefined && deadline !== null);
  if (deadline === undefined || deadline === null) {
    return <span>{t('actions.noDeadline')}</span>;
  }
  const left = Date.parse(deadline.at) - now;
  const time = left <= 0 ? t('actions.expired') : clock(left);
  return (
    <span className="pill" role="timer">
      {t(deadline.kind === 'HOLD' ? 'actions.holdLeft' : 'actions.settleLeft', {
        time,
      })}
    </span>
  );
}
