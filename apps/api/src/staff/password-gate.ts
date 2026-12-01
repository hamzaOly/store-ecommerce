export class PasswordBusyError extends Error {}

export const PASSWORD_GATE = { running: 4, waiting: 32 } as const;

export type GateLimits = { running: number; waiting: number };

export class PasswordGate {
  private active = 0;
  private readonly queue: (() => void)[] = [];

  constructor(private readonly limits: GateLimits) {}

  async run<T>(work: () => Promise<T>): Promise<T> {
    if (this.active < this.limits.running) {
      this.active += 1;
    } else if (this.queue.length < this.limits.waiting) {
      await new Promise<void>((resolve) => this.queue.push(resolve));
    } else {
      throw new PasswordBusyError();
    }
    try {
      return await work();
    } finally {
      const next = this.queue.shift();
      if (next === undefined) {
        this.active -= 1;
      } else {
        next();
      }
    }
  }
}
