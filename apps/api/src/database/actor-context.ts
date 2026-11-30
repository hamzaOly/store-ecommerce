import { Injectable } from '@nestjs/common';
import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import { PrismaService } from './prisma.service.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class InvalidActorError extends Error {}

export type Work<T> = (tx: Prisma.TransactionClient) => Promise<T>;

export async function runAsActor<T>(
  client: PrismaClient,
  actor: string | null,
  work: Work<T>,
): Promise<T> {
  if (actor !== null && !UUID.test(actor)) {
    throw new InvalidActorError('actor must be a UUID or null');
  }
  return client.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT set_config('app.actor_id', ${actor ?? ''}, true)`;
    return work(tx);
  });
}

@Injectable()
export class ActorContext {
  constructor(private readonly prisma: PrismaService) {}

  run<T>(actor: string | null, work: Work<T>): Promise<T> {
    return runAsActor(this.prisma.client, actor, work);
  }
}
