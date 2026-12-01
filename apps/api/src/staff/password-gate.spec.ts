import {
  PASSWORD_GATE,
  PasswordBusyError,
  PasswordGate,
} from './password-gate.js';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('PasswordGate', () => {
  it('holds the decided values', () => {
    expect(PASSWORD_GATE).toEqual({ running: 4, waiting: 32 });
  });

  it('runs at most the limit, queues the rest and refuses when full', async () => {
    const gate = new PasswordGate({ running: 2, waiting: 1 });
    const release = deferred();
    let running = 0;
    let peak = 0;
    const work = async () => {
      running += 1;
      peak = Math.max(peak, running);
      await release.promise;
      running -= 1;
      return 'done';
    };
    const started = [gate.run(work), gate.run(work), gate.run(work)];
    await expect(gate.run(work)).rejects.toBeInstanceOf(PasswordBusyError);
    await new Promise((r) => setTimeout(r, 10));
    expect(running).toBe(2);
    release.resolve();
    await expect(Promise.all(started)).resolves.toEqual([
      'done',
      'done',
      'done',
    ]);
    expect(peak).toBe(2);
    await expect(gate.run(() => Promise.resolve(1))).resolves.toBe(1);
  });

  it('frees the slot when the work fails', async () => {
    const gate = new PasswordGate({ running: 1, waiting: 0 });
    await expect(
      gate.run(() => Promise.reject(new Error('boom'))),
    ).rejects.toThrow('boom');
    await expect(gate.run(() => Promise.resolve('ok'))).resolves.toBe('ok');
  });
});
