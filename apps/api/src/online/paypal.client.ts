import { readFileSync } from 'node:fs';

export const PAYPAL_CLIENT = Symbol('PAYPAL_CLIENT');
const SANDBOX = 'https://api-m.sandbox.paypal.com';
const TIMEOUT_MS = 15_000;
const APPROVE_LINKS = ['payer-action', 'approve'];

export type NewOrder = {
  requestId: string;
  reference: string;
  invoiceId: string;
  value: string;
  returnUrl: string;
  cancelUrl: string;
};

export type Capture = {
  id: string;
  status: string;
  value: string;
  currency: string;
  customId: string | null;
  at: Date;
};

export type ProviderOrder = { status: string; capture: Capture | null };

export type CaptureResult =
  | { kind: 'captured'; order: ProviderOrder }
  | { kind: 'refused'; issue: string };

export interface PayPalClient {
  create(order: NewOrder): Promise<{ id: string; approveUrl: string }>;
  capture(id: string, requestId: string): Promise<CaptureResult>;
  get(id: string): Promise<ProviderOrder>;
}

export class PayPalError extends Error {}

type Reply = { status: number; body: unknown };

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

function first(value: unknown): Record<string, unknown> {
  return record(Array.isArray(value) ? value[0] : undefined);
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function readOrder(body: unknown): ProviderOrder {
  const order = record(body);
  const unit = first(order.purchase_units);
  const capture = first(record(unit.payments).captures);
  const id = text(capture.id);
  if (id === '') {
    return { status: text(order.status), capture: null };
  }
  const amount = record(capture.amount);
  const at = new Date(text(capture.create_time));
  return {
    status: text(order.status),
    capture: {
      id,
      status: text(capture.status),
      value: text(amount.value),
      currency: text(amount.currency_code),
      customId: text(capture.custom_id) || text(unit.custom_id) || null,
      at: Number.isNaN(at.getTime()) ? new Date() : at,
    },
  };
}

export function approveLink(body: unknown): string {
  const links = record(body).links;
  for (const rel of APPROVE_LINKS) {
    const found = Array.isArray(links)
      ? links.map(record).find((l) => l.rel === rel)
      : undefined;
    const href = text(found?.href);
    if (href === '') {
      continue;
    }
    const url = URL.parse(href);
    if (
      url?.protocol === 'https:' &&
      (url.hostname === 'paypal.com' || url.hostname.endsWith('.paypal.com'))
    ) {
      return href;
    }
  }
  throw new PayPalError('approval link is missing');
}

export class HttpPayPalClient implements PayPalClient {
  private token: { value: string; until: number } | null = null;

  constructor(
    private readonly id: string,
    private readonly secret: string,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  private async access(): Promise<string> {
    if (this.token !== null && this.token.until > Date.now()) {
      return this.token.value;
    }
    const basic = Buffer.from(`${this.id}:${this.secret}`).toString('base64');
    const reply = await this.send('/v1/oauth2/token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basic}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    });
    const body = record(reply.body);
    const value = text(body.access_token);
    if (reply.status !== 200 || value === '') {
      throw new PayPalError(`token refused with ${reply.status}`);
    }
    const seconds = typeof body.expires_in === 'number' ? body.expires_in : 0;
    this.token = { value, until: Date.now() + (seconds - 60) * 1000 };
    return value;
  }

  private async send(path: string, init: RequestInit): Promise<Reply> {
    let res: Response;
    try {
      res = await this.fetcher(`${SANDBOX}${path}`, {
        ...init,
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    } catch (error) {
      throw new PayPalError('provider is unreachable', { cause: error });
    }
  }

  private async call(
    method: 'GET' | 'POST',
    path: string,
    requestId?: string,
    body?: unknown,
  ): Promise<Reply> {
    const reply = await this.send(path, {
      method,
      headers: {
        Authorization: `Bearer ${await this.access()}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
        ...(requestId === undefined ? {} : { 'PayPal-Request-Id': requestId }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (reply.status === 401) {
      this.token = null;
    }
    return reply;
  }

  async create(order: NewOrder): Promise<{ id: string; approveUrl: string }> {
    const reply = await this.call(
      'POST',
      '/v2/checkout/orders',
      order.requestId,
      {
        intent: 'CAPTURE',
        purchase_units: [
          {
            custom_id: order.reference,
            invoice_id: order.invoiceId,
            description: `Order ${order.reference}`,
            amount: { currency_code: 'USD', value: order.value },
          },
        ],
        payment_source: {
          paypal: {
            experience_context: {
              shipping_preference: 'NO_SHIPPING',
              user_action: 'PAY_NOW',
              return_url: order.returnUrl,
              cancel_url: order.cancelUrl,
            },
          },
        },
      },
    );
    const id = text(record(reply.body).id);
    if ((reply.status !== 200 && reply.status !== 201) || id === '') {
      throw new PayPalError(`order refused with ${reply.status}`);
    }
    return { id, approveUrl: approveLink(reply.body) };
  }

  async capture(id: string, requestId: string): Promise<CaptureResult> {
    const reply = await this.call(
      'POST',
      `/v2/checkout/orders/${encodeURIComponent(id)}/capture`,
      requestId,
      {},
    );
    if (reply.status === 200 || reply.status === 201) {
      return { kind: 'captured', order: readOrder(reply.body) };
    }
    const issue = text(first(record(reply.body).details).issue);
    if (issue === 'ORDER_ALREADY_CAPTURED') {
      return { kind: 'captured', order: await this.get(id) };
    }
    if (reply.status === 422 && issue !== '') {
      return { kind: 'refused', issue };
    }
    throw new PayPalError(`capture failed with ${reply.status}`);
  }

  async get(id: string): Promise<ProviderOrder> {
    const reply = await this.call(
      'GET',
      `/v2/checkout/orders/${encodeURIComponent(id)}`,
    );
    if (reply.status !== 200) {
      throw new PayPalError(`lookup failed with ${reply.status}`);
    }
    return readOrder(reply.body);
  }
}

export function paypalFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): PayPalClient | null {
  const id = (env.PAYPAL_CLIENT_ID ?? '').trim();
  const file = (env.PAYPAL_CLIENT_SECRET_FILE ?? '').trim();
  const mode = (env.PAYPAL_ENV ?? 'sandbox').trim();
  if (mode !== 'sandbox' && mode !== '') {
    throw new Error('PAYPAL_ENV: only sandbox is supported');
  }
  if (id === '') {
    return null;
  }
  if (env.NODE_ENV === 'production') {
    throw new Error('PayPal sandbox is refused while NODE_ENV=production');
  }
  let secret = '';
  try {
    secret = readFileSync(file, 'utf8').trim();
  } catch (error) {
    throw new Error('PAYPAL_CLIENT_SECRET_FILE is missing or unreadable', {
      cause: error,
    });
  }
  if (secret === '') {
    throw new Error('PAYPAL_CLIENT_SECRET_FILE is empty');
  }
  return new HttpPayPalClient(id, secret);
}
