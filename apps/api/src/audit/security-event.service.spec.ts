import type { NetworkFingerprint } from '../crypto/network.js';
import type { PrismaService } from '../database/prisma.service.js';
import { SecurityEventService } from './security-event.service.js';

describe('SecurityEventService', () => {
  it('does not fail the request when the event cannot be written', async () => {
    const service = new SecurityEventService(
      {
        client: { $transaction: () => Promise.reject(new Error('db down')) },
      } as unknown as PrismaService,
      { of: () => Buffer.alloc(32) } as unknown as NetworkFingerprint,
    );
    await expect(
      service.record({
        type: 'authz.denied',
        severity: 'WARNING',
        network: '10.0.0.1',
        reason: 'permission',
      }),
    ).resolves.toBeUndefined();
  });
});
