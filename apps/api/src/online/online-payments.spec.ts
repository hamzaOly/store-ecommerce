import { Logger } from '@nestjs/common';
import type { PrismaService } from '../database/prisma.service.js';
import type { VerificationsService } from '../payments/verifications.service.js';
import { DRAIN_LIMIT_MS } from '../shutdown/http-drain.service.js';
import { OnlinePaymentsService } from './online-payments.service.js';
import { PayPalError, type PayPalClient } from './paypal.client.js';

const MINUTE = 60_000;

describe('PayPal check on shutdown', () => {
  const previous = process.env.HOLD_SWEEP_SECONDS;
  let asked: string[];
  let fail: (() => void) | undefined;
  let service: OnlinePaymentsService;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Logger.prototype, 'warn').mockReturnValue(undefined);
    process.env.HOLD_SWEEP_SECONDS = '30';
    asked = [];
    fail = undefined;
    const rows = ['first', 'second'].map((id) => ({ id, providerId: id }));
    const tx = { $queryRaw: () => Promise.resolve(rows) };
    const prisma = {
      client: { $transaction: (work: (t: unknown) => unknown) => work(tx) },
    };
    const paypal = {
      get: (id: string) => {
        asked.push(id);
        return new Promise((_, reject) => {
          fail = () => reject(new PayPalError('down'));
        });
      },
    };
    service = new OnlinePaymentsService(
      prisma as unknown as PrismaService,
      {} as VerificationsService,
      paypal as unknown as PayPalClient,
      'http://localhost:5173',
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    if (previous === undefined) {
      delete process.env.HOLD_SWEEP_SECONDS;
    } else {
      process.env.HOLD_SWEEP_SECONDS = previous;
    }
  });

  function stop(): { done: () => boolean; stopped: Promise<void> } {
    let done = false;
    const stopped = service.onApplicationShutdown().then(() => {
      done = true;
    });
    return { done: () => done, stopped };
  }

  it('checks every payment, never twice at once, when nothing stops it', async () => {
    service.onModuleInit();
    await vi.advanceTimersByTimeAsync(3 * MINUTE);
    expect(asked).toEqual(['first']);
    fail?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(asked).toEqual(['first', 'second']);
    service.onModuleDestroy();
  });

  it('finishes the payment in hand, starts no other and then stops', async () => {
    service.onModuleInit();
    await vi.advanceTimersByTimeAsync(MINUTE);
    service.onModuleDestroy();
    const { done, stopped } = stop();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(done()).toBe(false);
    fail?.();
    await stopped;
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    expect(asked).toEqual(['first']);
  });

  it('waits no longer than open requests, counted from the signal', async () => {
    service.onModuleInit();
    await vi.advanceTimersByTimeAsync(MINUTE);
    service.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(DRAIN_LIMIT_MS - 1_000);
    const { done, stopped } = stop();
    await vi.advanceTimersByTimeAsync(999);
    expect(done()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await stopped;
    expect(done()).toBe(true);
  });

  it('does not wait when no check is running', async () => {
    service.onModuleInit();
    service.onModuleDestroy();
    await service.onApplicationShutdown();
    expect(asked).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
