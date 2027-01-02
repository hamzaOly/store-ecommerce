import type { PrismaService } from '../database/prisma.service.js';
import type { VerificationsService } from '../payments/verifications.service.js';
import {
  OnlinePaymentsService,
  SWEEP_WAIT_MS,
} from './online-payments.service.js';
import type { PayPalClient } from './paypal.client.js';

describe('PayPal check on shutdown', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv('HOLD_SWEEP_SECONDS', '30');
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  const start = async () => {
    const service = new OnlinePaymentsService(
      {} as PrismaService,
      {} as VerificationsService,
      {} as PayPalClient,
      'http://localhost:5173',
    );
    let finish = () => {};
    const run = vi.spyOn(service, 'reconcile').mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(0);
        }),
    );
    service.onModuleInit();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(run).toHaveBeenCalledTimes(1);
    service.onModuleDestroy();
    let done = false;
    const stopped = service.onApplicationShutdown().then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(SWEEP_WAIT_MS - 1);
    expect(done).toBe(false);
    return { run, stopped, finish: () => finish(), isDone: () => done };
  };

  it('waits for the running check and starts no new one', async () => {
    const { run, stopped, finish } = await start();
    finish();
    await stopped;
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('gives up after the limit', async () => {
    const { isDone } = await start();
    await vi.advanceTimersByTimeAsync(1);
    expect(isDone()).toBe(true);
  });
});
