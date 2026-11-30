import type { NestExpressApplication } from '@nestjs/platform-express';

export const JSON_LIMIT = '16kb';

export function configureApp(app: NestExpressApplication): void {
  app.disable('x-powered-by');
  app.set('trust proxy', false);
  app.useBodyParser('json', { limit: JSON_LIMIT });
}
