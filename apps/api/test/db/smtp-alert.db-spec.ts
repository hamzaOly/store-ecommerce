import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { FinanceAlertService } from '../../src/notify/finance-alert.service.js';
import { mailerFromEnv } from '../../src/notify/mailer.js';
import type { OrderView } from '../../src/orders/order-view.js';

const API = process.env.MAILPIT_API ?? '';
const HOST = process.env.MAILPIT_SMTP_HOST ?? '';

type Message = { Subject: string; To: { Address: string }[] };

describe.skipIf(API === '' || HOST === '')(
  'alert through a real SMTP server',
  () => {
    it('delivers the alert to the local mail catcher', async () => {
      const reference = `ST-${randomBytes(2)
        .toString('hex')
        .toUpperCase()
        .replace(/[IOLU]/g, '7')}-ABCD`;
      const order: OrderView = {
        reference,
        status: 'OPEN',
        communicationStatus: 'ORDER_CREATED',
        paymentStatus: 'AWAITING_WALLET_INSTRUCTIONS',
        fulfillmentStatus: 'WAITING_FINANCE',
        deliveryMethod: 'PICKUP',
        productsTotalFils: 6250,
        currency: 'JOD',
        destinationCountry: null,
        items: [],
        holds: 'ACTIVE',
        holdsUntil: new Date(Date.now() + 15 * 60_000).toISOString(),
        createdAt: new Date().toISOString(),
      };
      const mailer = mailerFromEnv({ SMTP_HOST: HOST, SMTP_PORT: '1025' });
      expect(mailer).not.toBeNull();
      new FinanceAlertService(mailer, {
        to: 'finance@example.invalid',
        from: 'store@example.invalid',
      }).orderPlaced(order);
      let found: Message | undefined;
      for (let i = 0; i < 50 && found === undefined; i += 1) {
        await delay(100);
        const res = await fetch(`${API}/api/v1/messages`);
        const body = (await res.json()) as { messages: Message[] };
        found = body.messages.find((m) => m.Subject.includes(reference));
      }
      expect(found?.Subject).toBe(`New order ${reference} - 6.250 JOD`);
      expect(found?.To[0].Address).toBe('finance@example.invalid');
    });
  },
);
