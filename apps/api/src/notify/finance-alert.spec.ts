import { setTimeout as delay } from 'node:timers/promises';
import { Logger } from '@nestjs/common';
import {
  FinanceAlertService,
  SEND_WAIT_MS,
  kwd,
  minutesLeft,
} from './finance-alert.service.js';
import {
  alertConfigFromEnv,
  mailerFromEnv,
  type Mail,
  type Mailer,
} from './mailer.js';
import type { OrderView } from '../orders/order-view.js';

const CONFIG = { to: 'finance@example.invalid', from: 'store@example.invalid' };
const NOW = new Date('2026-12-03T10:00:00.000Z');

function order(overrides: Partial<OrderView> = {}): OrderView {
  return {
    reference: 'KW-7F3K-9Q2M',
    status: 'OPEN',
    communicationStatus: 'ORDER_CREATED',
    paymentStatus: 'AWAITING_WALLET_INSTRUCTIONS',
    fulfillmentStatus: 'WAITING_FINANCE',
    deliveryMethod: 'PICKUP',
    productsTotalFils: 4750,
    currency: 'KWD',
    items: [],
    holds: 'ACTIVE',
    holdsUntil: '2026-12-03T10:15:00.000Z',
    createdAt: '2026-12-03T10:00:00.000Z',
    ...overrides,
  };
}

function recorder() {
  const sent: Mail[] = [];
  const mailer: Mailer = {
    send: (mail) => {
      sent.push(mail);
      return Promise.resolve();
    },
  };
  return { sent, mailer };
}

describe('KWD amounts and time left', () => {
  it('writes whole fils as three decimals', () => {
    expect(kwd(0)).toBe('0.000');
    expect(kwd(5)).toBe('0.005');
    expect(kwd(1250)).toBe('1.250');
    expect(kwd(4750)).toBe('4.750');
    expect(kwd(1_000_000)).toBe('1000.000');
  });

  it('counts whole minutes left and never goes below zero', () => {
    expect(minutesLeft(null, NOW)).toBeNull();
    expect(minutesLeft('2026-12-03T10:15:00.000Z', NOW)).toBe(15);
    expect(minutesLeft('2026-12-03T10:14:59.999Z', NOW)).toBe(14);
    expect(minutesLeft('2026-12-03T10:00:00.000Z', NOW)).toBe(0);
    expect(minutesLeft('2026-12-03T09:00:00.000Z', NOW)).toBe(0);
  });
});

describe('Finance alert', () => {
  it('sends the order number, total and time left to the configured address', async () => {
    const { sent, mailer } = recorder();
    new FinanceAlertService(mailer, CONFIG).orderPlaced(order(), NOW);
    await delay(10);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      from: CONFIG.from,
      to: CONFIG.to,
      subject: 'New order KW-7F3K-9Q2M - 4.750 KWD',
    });
    expect(sent[0].text).toContain('Order: KW-7F3K-9Q2M');
    expect(sent[0].text).toContain('Total: 4.750 KWD');
    expect(sent[0].text).toContain('Placed: 2026-12-03T10:00:00.000Z');
    expect(sent[0].text).toContain(
      'Time left before the hold is released: 15 min (until 2026-12-03T10:15:00.000Z).',
    );
  });

  it('says so when the order has no warehouse hold', async () => {
    const { sent, mailer } = recorder();
    new FinanceAlertService(mailer, CONFIG).orderPlaced(
      order({ holdsUntil: null }),
      NOW,
    );
    await delay(10);
    expect(sent[0].text).toContain('No warehouse hold on this order.');
    expect(sent[0].text).not.toContain('Time left');
  });

  it('leaves out personal data, items and addresses', async () => {
    const { sent, mailer } = recorder();
    new FinanceAlertService(mailer, CONFIG).orderPlaced(
      order({
        items: [
          {
            variantId: 'v',
            sku: 'SECRET-SKU',
            nameAr: 'a',
            nameEn: 'Secret product',
            attributes: {},
            quantity: 1,
            unitPriceFils: 1,
            lineTotalFils: 1,
          },
        ],
      }),
      NOW,
    );
    await delay(10);
    expect(sent[0].text).not.toMatch(/SECRET|product|phone|address/i);
  });

  it('does nothing without a mailer or an address', async () => {
    const { sent, mailer } = recorder();
    new FinanceAlertService(null, CONFIG).orderPlaced(order(), NOW);
    new FinanceAlertService(mailer, null).orderPlaced(order(), NOW);
    await delay(10);
    expect(sent).toHaveLength(0);
  });

  it('returns at once and swallows a failing or hanging mailer', async () => {
    const failing: Mailer = { send: () => Promise.reject(new Error('down')) };
    const hanging: Mailer = { send: () => new Promise<void>(() => undefined) };
    const throwing: Mailer = {
      send: () => {
        throw new Error('sync');
      },
    };
    for (const mailer of [failing, hanging, throwing]) {
      expect(() =>
        new FinanceAlertService(mailer, CONFIG).orderPlaced(order(), NOW),
      ).not.toThrow();
    }
    await delay(20);
  });

  it('waits on shutdown for the emails that are still being sent', async () => {
    const finish: (() => void)[] = [];
    const mailer: Mailer = {
      send: (mail) =>
        new Promise<void>((resolve, reject) => {
          finish.push(
            mail.subject.includes('KW-FA11')
              ? () => reject(new Error('down'))
              : resolve,
          );
        }),
    };
    const alerts = new FinanceAlertService(mailer, CONFIG);
    const warn = vi.spyOn(Logger.prototype, 'warn').mockReturnValue(undefined);
    await alerts.onApplicationShutdown();
    alerts.orderPlaced(order(), NOW);
    alerts.orderPlaced(order({ reference: 'KW-FA11-0000' }), NOW);
    let done = false;
    const stopped = alerts.onApplicationShutdown().then(() => {
      done = true;
    });
    await delay(10);
    expect(finish).toHaveLength(2);
    finish[0]();
    await delay(10);
    expect(done).toBe(false);
    finish[1]();
    await stopped;
    expect(done).toBe(true);
    expect(alerts['sending'].size).toBe(0);
    expect(warn.mock.calls).toEqual([['finance alert failed: Error']]);
    warn.mockRestore();
  });

  it('gives up on shutdown when the mail server hangs', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(Logger.prototype, 'warn').mockReturnValue(undefined);
    try {
      const alerts = new FinanceAlertService(
        { send: () => new Promise<void>(() => undefined) },
        CONFIG,
      );
      alerts.orderPlaced(order(), NOW);
      let done = false;
      const stopped = alerts.onApplicationShutdown().then(() => {
        done = true;
      });
      await vi.advanceTimersByTimeAsync(SEND_WAIT_MS - 1);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(done).toBe(true);
      await stopped;
      expect(warn).toHaveBeenCalledExactlyOnceWith(
        'finance alerts not sent before shutdown: 1',
      );
    } finally {
      warn.mockRestore();
      vi.useRealTimers();
    }
  });
});

describe('mail settings from the environment', () => {
  it('needs a valid recipient and sender', () => {
    expect(
      alertConfigFromEnv({
        FINANCE_ALERT_EMAIL: ' finance@example.invalid ',
        MAIL_FROM: 'store@example.invalid',
      }),
    ).toEqual(CONFIG);
    for (const bad of [
      {},
      { FINANCE_ALERT_EMAIL: '', MAIL_FROM: CONFIG.from },
      { FINANCE_ALERT_EMAIL: CONFIG.to },
      { FINANCE_ALERT_EMAIL: 'no-at-sign', MAIL_FROM: CONFIG.from },
      { FINANCE_ALERT_EMAIL: 'a@b.c, d@e.f', MAIL_FROM: CONFIG.from },
      { FINANCE_ALERT_EMAIL: 'a b@c.d', MAIL_FROM: CONFIG.from },
      { FINANCE_ALERT_EMAIL: CONFIG.to, MAIL_FROM: 'bad' },
    ]) {
      expect(alertConfigFromEnv(bad)).toBeNull();
    }
  });

  it('builds a mailer only for a usable SMTP host and port', () => {
    expect(mailerFromEnv({})).toBeNull();
    expect(mailerFromEnv({ SMTP_HOST: '  ' })).toBeNull();
    expect(mailerFromEnv({ SMTP_HOST: 'mailpit', SMTP_PORT: 'x' })).toBeNull();
    expect(mailerFromEnv({ SMTP_HOST: 'mailpit', SMTP_PORT: '0' })).toBeNull();
    expect(
      mailerFromEnv({ SMTP_HOST: 'mailpit', SMTP_PORT: '70000' }),
    ).toBeNull();
    expect(mailerFromEnv({ SMTP_HOST: 'mailpit' })).not.toBeNull();
    expect(
      mailerFromEnv({ SMTP_HOST: 'mailpit', SMTP_PORT: '1025' }),
    ).not.toBeNull();
  });
});
