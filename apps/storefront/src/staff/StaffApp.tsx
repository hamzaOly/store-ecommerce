import { useState } from 'react';
import { StaffApiError, staffApi } from './api';
import { AuditScreen } from './AuditScreen';
import { CatalogScreen } from './CatalogScreen';
import type { StaffKey } from './i18n/messages';
import { useStaffLocale } from './i18n/locale';
import { OrdersScreen } from './OrdersScreen';
import { RefundsScreen } from './RefundsScreen';
import { ReportsScreen } from './ReportsScreen';
import { SignIn } from './SignIn';
import { useStaffLoad } from './useStaffLoad';

type Tab = 'catalog' | 'finance' | 'sales' | 'refunds' | 'reports' | 'audit';

const TABS: { id: Tab; needs: string[] }[] = [
  { id: 'catalog', needs: ['catalog:edit'] },
  { id: 'finance', needs: ['orders:read_unpaid'] },
  { id: 'sales', needs: ['orders:read_paid'] },
  {
    id: 'refunds',
    needs: [
      'refunds:request',
      'refunds:approve',
      'refunds:approve_large',
      'refunds:execute',
    ],
  },
  { id: 'reports', needs: ['costs:read'] },
  { id: 'audit', needs: ['audit:read_all', 'audit:read_finance'] },
];

function LanguageToggle() {
  const { locale, setLocale, t } = useStaffLocale();
  return (
    <button
      type="button"
      className="ghost"
      lang={locale === 'ar' ? 'en' : 'ar'}
      aria-label={t('staff.languageLabel')}
      onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')}
    >
      {t('staff.language')}
    </button>
  );
}

export function StaffApp() {
  const { t } = useStaffLocale();
  const [round, setRound] = useState(0);
  const [tab, setTab] = useState<Tab>('catalog');
  const session = useStaffLoad(
    (signal) => staffApi.session(signal),
    `session:${round}`,
  );

  if (session.state.status === 'loading') {
    return <output>{t('common.loading')}</output>;
  }
  if (session.state.status === 'error') {
    if (session.state.code === 401) {
      return <SignIn onDone={() => setRound((n) => n + 1)} />;
    }
    return (
      <p role="alert">
        {t('staff.unreachable')}{' '}
        <button type="button" onClick={session.reload}>
          {t('common.retry')}
        </button>
      </p>
    );
  }

  const granted = session.state.data.permissions;
  const visible = TABS.filter(
    (entry) =>
      granted === undefined || entry.needs.some((p) => granted.includes(p)),
  ).map((entry) => entry.id);
  const active = visible.includes(tab) ? tab : (visible[0] ?? null);

  async function signOut() {
    try {
      await staffApi.signOut();
    } catch (error) {
      if (!(error instanceof StaffApiError)) {
        throw error;
      }
    }
    setRound((n) => n + 1);
  }

  return (
    <>
      <header className="bar top">
        <strong>{t('staff.title')}</strong>
        <span className="row">
          <LanguageToggle />
          <button
            type="button"
            className="ghost"
            onClick={() => void signOut()}
          >
            {t('staff.signOut')}
          </button>
        </span>
      </header>
      <nav aria-label={t('staff.sections')} className="bar tabs">
        {visible.map((id) => (
          <button
            key={id}
            type="button"
            aria-current={active === id ? 'page' : undefined}
            onClick={() => setTab(id)}
          >
            {t(`tab.${id}` as StaffKey)}
          </button>
        ))}
      </nav>
      <main>
        {active === null ? <p className="hint">{t('tab.none')}</p> : null}
        {active === null ? null : (
          <p className="hint">{t(`tab.${active}.hint` as StaffKey)}</p>
        )}
        {active === 'catalog' ? <CatalogScreen /> : null}
        {active === 'finance' ? <OrdersScreen kind="finance" /> : null}
        {active === 'sales' ? <OrdersScreen kind="sales" /> : null}
        {active === 'refunds' ? <RefundsScreen /> : null}
        {active === 'reports' ? <ReportsScreen /> : null}
        {active === 'audit' ? <AuditScreen /> : null}
      </main>
    </>
  );
}
