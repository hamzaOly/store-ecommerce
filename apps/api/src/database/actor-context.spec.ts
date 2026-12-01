import type { PrismaClient } from '../generated/prisma/client.js';
import { InvalidActorError, runAsActor } from './actor-context.js';

function client(): { client: PrismaClient; calls: () => number } {
  let count = 0;
  const fake = {
    $transaction: () => {
      count += 1;
      return Promise.resolve(undefined);
    },
  } as unknown as PrismaClient;
  return { client: fake, calls: () => count };
}

describe('runAsActor', () => {
  it.each([
    'not-a-uuid',
    '',
    "00000000-0000-0000-0000-000000000000' OR '1'='1",
    '00000000-0000-0000-0000-00000000000g',
  ])('refuses %j before opening a transaction', async (actor) => {
    const c = client();
    await expect(
      runAsActor(c.client, actor, () => Promise.resolve()),
    ).rejects.toBeInstanceOf(InvalidActorError);
    expect(c.calls()).toBe(0);
  });

  it.each([null, '0196f1d2-7c3a-7b2e-8a4f-1c2d3e4f5a6b'])(
    'opens one transaction for %j',
    async (actor) => {
      const c = client();
      await runAsActor(c.client, actor, () => Promise.resolve());
      expect(c.calls()).toBe(1);
    },
  );
});
