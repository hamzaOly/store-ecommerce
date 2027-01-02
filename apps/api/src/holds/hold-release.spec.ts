import { HoldReleaseService } from './hold-release.service.js';
import type { PrismaService } from '../database/prisma.service.js';

describe('hold release schedule', () => {
  const previous = process.env.HOLD_SWEEP_SECONDS;

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    if (previous === undefined) {
      delete process.env.HOLD_SWEEP_SECONDS;
    } else {
      process.env.HOLD_SWEEP_SECONDS = previous;
    }
  });

  const make = () => new HoldReleaseService({} as PrismaService);

  it('does nothing unless a valid number of seconds is set', async () => {
    for (const value of [undefined, '', '0', 'x', '-5', '1.5', '100000']) {
      if (value === undefined) {
        delete process.env.HOLD_SWEEP_SECONDS;
      } else {
        process.env.HOLD_SWEEP_SECONDS = value;
      }
      const service = make();
      const run = vi.spyOn(service, 'releaseDue').mockResolvedValue([]);
      service.onModuleInit();
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(run).not.toHaveBeenCalled();
      service.onModuleDestroy();
    }
  });

  it('runs on every tick, never twice at once, survives a failure and stops on shutdown', async () => {
    process.env.HOLD_SWEEP_SECONDS = '30';
    const service = make();
    let finish: (() => void) | undefined;
    const run = vi
      .spyOn(service, 'releaseDue')
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = () => resolve([]);
          }),
      )
      .mockRejectedValueOnce(new Error('db down'))
      .mockResolvedValue([]);
    service.onModuleInit();
    await vi.advanceTimersByTimeAsync(29_000);
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(90_000);
    expect(run).toHaveBeenCalledTimes(1);
    finish?.();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(run).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(run).toHaveBeenCalledTimes(3);
    service.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('waits for a running release on shutdown, also when it fails', async () => {
    process.env.HOLD_SWEEP_SECONDS = '30';
    const service = make();
    await service.onApplicationShutdown();
    let fail: ((error: Error) => void) | undefined;
    vi.spyOn(service, 'releaseDue').mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          fail = reject;
        }),
    );
    service.onModuleInit();
    await vi.advanceTimersByTimeAsync(30_000);
    service.onModuleDestroy();
    let done = false;
    const stopped = service.onApplicationShutdown().then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(done).toBe(false);
    fail?.(new Error('db down'));
    await stopped;
    expect(done).toBe(true);
  });
});
