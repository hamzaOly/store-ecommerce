import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { storeUrl } from './online-payments.service.js';
import {
  approveLink,
  HttpPayPalClient,
  PayPalError,
  paypalFromEnv,
} from './paypal.client.js';

const APPROVE = 'https://www.sandbox.paypal.com/checkoutnow?token=5O1';
const CAPTURED = {
  status: 'COMPLETED',
  purchase_units: [
    {
      payments: {
        captures: [
          {
            id: 'CAP1',
            status: 'COMPLETED',
            amount: { currency_code: 'USD', value: '12.50' },
            custom_id: 'ST-7F3K-9Q2M',
            create_time: '2026-12-29T10:00:00Z',
          },
        ],
      },
    },
  ],
};

type Call = { url: string; init: RequestInit };

function client(replies: [number, unknown][]) {
  const calls: Call[] = [];
  const fetcher = ((url: string, init: RequestInit) => {
    calls.push({ url, init });
    const next = url.endsWith('/oauth2/token')
      ? ([200, { access_token: 'T', expires_in: 3600 }] as const)
      : (replies.shift() as [number, unknown]);
    return Promise.resolve(
      new Response(JSON.stringify(next[1]), { status: next[0] }),
    );
  }) as unknown as typeof fetch;
  return { calls, paypal: new HttpPayPalClient('id', 'secret', fetcher) };
}

const ORDER = {
  requestId: 'r-1',
  reference: 'ST-7F3K-9Q2M',
  invoiceId: 'ST-7F3K-9Q2M-r-1',
  value: '12.50',
  returnUrl: 'http://localhost:5173/orders/ST-7F3K-9Q2M?paypal=return',
  cancelUrl: 'http://localhost:5173/orders/ST-7F3K-9Q2M?paypal=cancel',
};

describe('PayPal client', () => {
  it('creates a sandbox order with an idempotency key and reuses the token', async () => {
    const link = { rel: 'payer-action', href: APPROVE };
    const reply: [number, unknown] = [200, { id: '5O1', links: [link] }];
    const { calls, paypal } = client([reply, reply]);
    expect(await paypal.create(ORDER)).toEqual({
      id: '5O1',
      approveUrl: APPROVE,
    });
    await paypal.create(ORDER);
    expect(calls.filter((c) => c.url.endsWith('/token'))).toHaveLength(1);
    expect(
      calls.every((c) => c.url.startsWith('https://api-m.sandbox.paypal.com/')),
    ).toBe(true);
    const headers = calls[1].init.headers as Record<string, string>;
    expect(headers['PayPal-Request-Id']).toBe('r-1');
    const body = JSON.parse(calls[1].init.body as string) as {
      purchase_units: { amount: object; custom_id: string }[];
    };
    expect(body.purchase_units[0]).toMatchObject({
      amount: { currency_code: 'USD', value: '12.50' },
      custom_id: 'ST-7F3K-9Q2M',
    });
  });

  it('refuses an approval link outside PayPal', () => {
    for (const href of [
      'https://paypal.com.evil.test/x',
      'http://www.paypal.com/x',
      'https://evilpaypal.com/x',
      '',
    ]) {
      expect(() => approveLink({ links: [{ rel: 'approve', href }] })).toThrow(
        PayPalError,
      );
    }
  });

  it('reads a capture, a refusal and an earlier capture', async () => {
    const { paypal } = client([
      [201, CAPTURED],
      [422, { details: [{ issue: 'ORDER_NOT_APPROVED' }] }],
      [422, { details: [{ issue: 'ORDER_ALREADY_CAPTURED' }] }],
      [200, CAPTURED],
      [500, {}],
    ]);
    const done = await paypal.capture('5O1', 'c');
    expect(done).toMatchObject({
      kind: 'captured',
      order: { capture: { id: 'CAP1', value: '12.50', currency: 'USD' } },
    });
    expect(await paypal.capture('5O1', 'c')).toEqual({
      kind: 'refused',
      issue: 'ORDER_NOT_APPROVED',
    });
    expect(await paypal.capture('5O1', 'c')).toEqual(done);
    await expect(paypal.capture('5O1', 'c')).rejects.toThrow(PayPalError);
  });

  it('starts only with sandbox settings', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'pp-')), 'secret');
    writeFileSync(file, 's\n');
    const env = { PAYPAL_CLIENT_ID: 'id', PAYPAL_CLIENT_SECRET_FILE: file };
    expect(paypalFromEnv({})).toBeNull();
    expect(paypalFromEnv(env)).not.toBeNull();
    expect(() => paypalFromEnv({ ...env, PAYPAL_ENV: 'live' })).toThrow();
    expect(() => paypalFromEnv({ ...env, NODE_ENV: 'production' })).toThrow();
    expect(() =>
      paypalFromEnv({ ...env, PAYPAL_CLIENT_SECRET_FILE: '/none' }),
    ).toThrow();
  });

  it('uses only the origin of the store address', () => {
    expect(storeUrl({})).toBe('http://localhost:5173');
    expect(storeUrl({ PUBLIC_STORE_URL: 'https://shop.test/x?y' })).toBe(
      'https://shop.test',
    );
    expect(() => storeUrl({ PUBLIC_STORE_URL: 'javascript:1' })).toThrow();
  });
});
