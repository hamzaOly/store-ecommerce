import { useState } from 'react';
import { StaffApiError, staffApi } from './api';
import { AuditScreen } from './AuditScreen';
import { CatalogScreen } from './CatalogScreen';
import { OrdersScreen } from './OrdersScreen';
import { RefundsScreen } from './RefundsScreen';
import { ReportsScreen } from './ReportsScreen';
import { SignIn } from './SignIn';
import { useStaffLoad } from './useStaffLoad';

export function StaffApp() {
  const [round, setRound] = useState(0);
  const [tab, setTab] = useState<
    'catalog' | 'finance' | 'sales' | 'refunds' | 'reports' | 'audit'
  >('catalog');
  const session = useStaffLoad(
    (signal) => staffApi.session(signal),
    `session:${round}`,
  );

  if (session.state.status === 'loading') {
    return <output>Loading</output>;
  }
  if (session.state.status === 'error') {
    if (session.state.code === 401) {
      return <SignIn onDone={() => setRound((n) => n + 1)} />;
    }
    return (
      <p role="alert">
        Could not reach the server.{' '}
        <button type="button" onClick={session.reload}>
          Retry
        </button>
      </p>
    );
  }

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
      <header className="bar">
        <strong>Store staff</strong>
        <button type="button" onClick={() => void signOut()}>
          Sign out
        </button>
      </header>
      <nav aria-label="Sections" className="bar">
        {(
          [
            ['catalog', 'Catalog'],
            ['finance', 'Finance inbox'],
            ['sales', 'Sales queue'],
            ['refunds', 'Refunds'],
            ['reports', 'Reports'],
            ['audit', 'Audit'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-current={tab === id ? 'page' : undefined}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </nav>
      <main>
        {tab === 'catalog' ? <CatalogScreen /> : null}
        {tab === 'finance' ? <OrdersScreen kind="finance" /> : null}
        {tab === 'sales' ? <OrdersScreen kind="sales" /> : null}
        {tab === 'refunds' ? <RefundsScreen /> : null}
        {tab === 'reports' ? <ReportsScreen /> : null}
        {tab === 'audit' ? <AuditScreen /> : null}
      </main>
    </>
  );
}
