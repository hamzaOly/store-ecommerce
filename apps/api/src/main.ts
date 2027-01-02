import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { warnStepUpSkip } from './authz/step-up-skip.js';
import { configureApp } from './configure-app.js';
import { enableShutdown } from './shutdown/enable-shutdown.js';

async function bootstrap() {
  warnStepUpSkip();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
  });
  configureApp(app);
  enableShutdown(app);
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
