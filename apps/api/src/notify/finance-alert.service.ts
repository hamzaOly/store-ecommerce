import { Inject, Injectable, Logger } from '@nestjs/common';
import type { OrderView } from '../orders/order-view.js';
import {
  ALERT_CONFIG,
  MAILER,
  type AlertConfig,
  type Mailer,
} from './mailer.js';

export function kwd(fils: number): string {
  const whole = Math.floor(fils / 1000);
  const part = String(fils % 1000).padStart(3, '0');
  return `${whole}.${part}`;
}

export function minutesLeft(until: string | null, now: Date): number | null {
  if (until === null) {
    return null;
  }
  const ms = new Date(until).getTime() - now.getTime();
  return Math.max(0, Math.floor(ms / 60_000));
}

@Injectable()
export class FinanceAlertService {
  private readonly log = new Logger(FinanceAlertService.name);

  constructor(
    @Inject(MAILER) private readonly mailer: Mailer | null,
    @Inject(ALERT_CONFIG) private readonly config: AlertConfig | null,
  ) {}

  orderPlaced(order: OrderView, now: Date = new Date()): void {
    if (this.mailer === null || this.config === null) {
      return;
    }
    const { mailer, config } = this;
    const left = minutesLeft(order.holdsUntil, now);
    const hold =
      left === null
        ? 'No warehouse hold on this order.'
        : `Time left before the hold is released: ${left} min (until ${order.holdsUntil}).`;
    void Promise.resolve()
      .then(() =>
        mailer.send({
          from: config.from,
          to: config.to,
          subject: `New order ${order.reference} - ${kwd(order.productsTotalFils)} ${order.currency}`,
          text: [
            'A customer confirmed a new order.',
            `Order: ${order.reference}`,
            `Total: ${kwd(order.productsTotalFils)} ${order.currency}`,
            `Placed: ${order.createdAt}`,
            hold,
            'Open the Finance inbox and mark the WhatsApp message as received when it arrives.',
          ].join('\n'),
        }),
      )
      .catch((error: unknown) => {
        this.log.warn(
          `finance alert failed: ${error instanceof Error ? error.name : 'error'}`,
        );
      });
  }
}
