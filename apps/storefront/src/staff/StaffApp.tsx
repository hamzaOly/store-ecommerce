import { useState } from 'react';
import { StaffApiError, staffApi } from './api';
import { CatalogScreen } from './CatalogScreen';
import { SignIn } from './SignIn';
import { useStaffLoad } from './useStaffLoad';

export function StaffApp() {
  const [round, setRound] = useState(0);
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
      <main>
        <CatalogScreen />
      </main>
    </>
  );
}
