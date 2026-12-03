import { Module } from '@nestjs/common';
import { FinanceAlertService } from './finance-alert.service.js';
import {
  ALERT_CONFIG,
  MAILER,
  alertConfigFromEnv,
  mailerFromEnv,
} from './mailer.js';

@Module({
  providers: [
    { provide: MAILER, useFactory: () => mailerFromEnv(process.env) },
    {
      provide: ALERT_CONFIG,
      useFactory: () => alertConfigFromEnv(process.env),
    },
    FinanceAlertService,
  ],
  exports: [FinanceAlertService],
})
export class NotifyModule {}
