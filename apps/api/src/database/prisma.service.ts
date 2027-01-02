import { Injectable, OnApplicationShutdown } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { readAppPassword } from './app-secret.js';

export type DatabaseOptions = {
  host: string;
  port: number;
  database: string;
  max: number;
  passwordFile?: string;
};

export function databaseOptions(
  env: NodeJS.ProcessEnv = process.env,
): DatabaseOptions {
  return {
    host: env.PGHOST ?? 'postgres',
    port: Number(env.PGPORT ?? 5432),
    database: env.PGDATABASE ?? 'store_dev',
    max: Number(env.PG_POOL_MAX ?? 10),
    passwordFile: env.PG_APP_PASSWORD_FILE,
  };
}

export function createPrismaClient(options: DatabaseOptions): PrismaClient {
  const adapter = new PrismaPg(
    {
      host: options.host,
      port: options.port,
      database: options.database,
      user: 'store_app',
      password: readAppPassword(options.passwordFile),
      max: options.max,
    },
    { schema: 'app' },
  );
  return new PrismaClient({ adapter });
}

@Injectable()
export class PrismaService implements OnApplicationShutdown {
  readonly client: PrismaClient = createPrismaClient(databaseOptions());

  async onApplicationShutdown(): Promise<void> {
    await this.client.$disconnect();
  }
}
