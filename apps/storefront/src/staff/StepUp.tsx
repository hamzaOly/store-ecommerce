import { useState, type FormEvent } from 'react';
import { field } from './form';
import { staffApi } from './api';

export function StepUp({
  onDone,
  onCancel,
}: {
  onDone: () => void;
  onCancel: () => void;
}) {
  const [failed, setFailed] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await staffApi.stepUp(field(form, 'code'));
      onDone();
    } catch {
      setFailed(true);
    }
  }

  return (
    <form
      className="panel"
      aria-label="Confirm with a new code"
      onSubmit={(e) => void submit(e)}
    >
      <p>This change needs a fresh authenticator code.</p>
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
      {failed ? <p role="alert">The code was not accepted.</p> : null}
      <button type="submit">Confirm</button>
      <button type="button" onClick={onCancel}>
        Cancel
      </button>
    </form>
  );
}
