import type { Server } from 'node:http';
import {
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';

export const DRAIN_LIMIT_MS = 7_000;
const IDLE_CHECK_MS = 100;

@Injectable()
export class HttpDrainService implements BeforeApplicationShutdown {
  private readonly log = new Logger(HttpDrainService.name);

  constructor(private readonly host: HttpAdapterHost) {}

  beforeApplicationShutdown(): void {
    const server = this.host.httpAdapter?.getHttpServer() as Server | undefined;
    if (server?.listening !== true) {
      return;
    }
    const idle = setInterval(
      () => server.closeIdleConnections(),
      IDLE_CHECK_MS,
    );
    const limit = setTimeout(() => {
      this.log.warn(
        `connections still open after ${DRAIN_LIMIT_MS} ms were cut`,
      );
      server.closeAllConnections();
    }, DRAIN_LIMIT_MS);
    server.once('close', () => {
      clearInterval(idle);
      clearTimeout(limit);
    });
  }
}
