import { useState, type FormEvent } from 'react';
import { field } from './form';
import { StaffApiError, staffApi } from './api';

export function SignIn({ onDone }: { onDone: () => void }) {
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setFailed(null);
    try {
      await staffApi.signIn(
        field(form, 'login'),
        field(form, 'password'),
        field(form, 'code'),
      );
      onDone();
    } catch (error) {
      setFailed(
        error instanceof StaffApiError && error.status === 429
          ? 'Too many attempts. Wait and try again.'
          : 'Sign in failed. Check the details and the code.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="narrow">
      <h1>Staff sign in</h1>
      <form onSubmit={(e) => void submit(e)}>
        <label>
          Login
          <input name="login" autoComplete="username" required maxLength={64} />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            required
            maxLength={512}
          />
        </label>
        <label>
          Authenticator code
          <input
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            maxLength={6}
          />
        </label>
        {failed === null ? null : <p role="alert">{failed}</p>}
        <button type="submit" disabled={busy}>
          Sign in
        </button>
      </form>
    </main>
  );
}
