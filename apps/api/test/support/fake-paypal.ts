import type {
  Capture,
  CaptureResult,
  NewOrder,
  PayPalClient,
  ProviderOrder,
} from '../../src/online/paypal.client.js';
import { PayPalError } from '../../src/online/paypal.client.js';

type Held = { order: NewOrder; capture: Capture | null };

export class FakePayPal implements PayPalClient {
  readonly created: NewOrder[] = [];
  readonly requests: string[] = [];
  readonly held = new Map<string, Held>();
  refuse: string | null = null;
  down = false;
  lost = false;
  change: Partial<Capture> = {};

  reset(): void {
    this.refuse = null;
    this.down = false;
    this.lost = false;
    this.change = {};
  }

  create(order: NewOrder): Promise<{ id: string; approveUrl: string }> {
    if (this.down) {
      return Promise.reject(new PayPalError('down'));
    }
    this.created.push(order);
    const id = `PP${order.requestId.replace(/-/g, '').toUpperCase()}`;
    this.held.set(id, { order, capture: null });
    return Promise.resolve({
      id,
      approveUrl: `https://www.sandbox.paypal.com/checkoutnow?token=${id}`,
    });
  }

  capture(id: string, requestId: string): Promise<CaptureResult> {
    if (this.down) {
      return Promise.reject(new PayPalError('down'));
    }
    if (this.refuse !== null) {
      return Promise.resolve({ kind: 'refused', issue: this.refuse });
    }
    this.requests.push(requestId);
    const held = this.held.get(id) as Held;
    held.capture ??= {
      id: `CAP${id}`,
      status: 'COMPLETED',
      value: held.order.value,
      currency: 'USD',
      customId: held.order.reference,
      at: new Date(),
      ...this.change,
    };
    if (this.lost) {
      return Promise.reject(new PayPalError('lost reply'));
    }
    return Promise.resolve({ kind: 'captured', order: this.view(held) });
  }

  get(id: string): Promise<ProviderOrder> {
    return Promise.resolve(this.view(this.held.get(id) as Held));
  }

  private view(held: Held): ProviderOrder {
    return {
      status: held.capture === null ? 'APPROVED' : 'COMPLETED',
      capture: held.capture,
    };
  }
}
