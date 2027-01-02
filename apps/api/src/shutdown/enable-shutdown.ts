import { ShutdownSignal, type INestApplicationContext } from '@nestjs/common';

export function enableShutdown(app: INestApplicationContext): void {
  app.enableShutdownHooks([ShutdownSignal.SIGTERM, ShutdownSignal.SIGINT], {
    useProcessExit: true,
  });
}
