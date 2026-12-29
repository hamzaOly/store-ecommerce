import { fireEvent, screen, waitFor } from '@testing-library/react';
import type { Order, Session } from '../api';
import { mockApi, renderAt, type Reply } from '../test/render';
import { COUNTRIES, countryOptions } from './countries';

const REFERENCE = 'ST-7F3K-9Q2M';
const SIGNED: Session = {
  audience: 'CUSTOMER',
  authStrength: 'SOCIAL_AND_PHONE_OTP',
  phoneVerified: true,
};

function order(extra: Partial<Order> = {}): Order {
  return {
    reference: REFERENCE,
    status: 'OPEN',
    communicationStatus: 'ORDER_CREATED',
    paymentStatus: 'AWAITING_WALLET_INSTRUCTIONS',
    fulfillmentStatus: 'WAITING_FINANCE',
    deliveryMethod: 'DELIVERY',
    destinationCountry: 'BR',
    productsTotalFils: 1450,
    currency: 'USD',
    items: [],
    holds: 'ACTIVE',
    holdsUntil: '2026-12-29T10:15:00.000Z',
    createdAt: '2026-12-29T10:00:00.000Z',
    ...extra,
  };
}

type Plan = {
  order: Order;
  state?: Reply;
  start?: Reply;
  capture?: Reply;
  googleClientId?: string | null;
  google?: Reply;
  session?: Session | null;
};

function setup(plan: Plan) {
  return mockApi((url, method) => {
    const path = url.pathname.replace('/api', '');
    const currency = url.searchParams.get('currency') ?? 'JOD';
    if (path === '/auth/session') {
      return plan.session === null
        ? { status: 401, body: { error: 'not_signed_in' } }
        : { body: plan.session ?? SIGNED };
    }
    if (path === '/cart') {
      return { body: { lines: [], subtotalFils: 0, currency, itemCount: 0 } };
    }
    if (path === '/catalog/products') {
      const dollars = currency === 'USD';
      return {
        body: {
          currency,
          page: 1,
          pageSize: 24,
          total: 1,
          items: [
            {
              slug: 'mug',
              nameAr: 'كوب',
              nameEn: 'Mug',
              priceFils: dollars ? 1410 : 10000,
              available: true,
              imageId: null,
              singleVariantId: 'v1',
            },
          ],
        },
      };
    }
    if (path === '/store-options') {
      return {
        body: { googleClientId: plan.googleClientId ?? null, paypal: true },
      };
    }
    if (path === '/auth/social/nonce') {
      return { body: { nonce: 'hashed-nonce' } };
    }
    if (path === '/auth/social/google') {
      return plan.google ?? { body: { signedIn: true } };
    }
    if (path === `/orders/${REFERENCE}`) {
      return { body: { order: plan.order, financeWhatsappE164: null } };
    }
    if (path === `/orders/${REFERENCE}/paypal`) {
      return method === 'GET'
        ? (plan.state ?? { body: { enabled: true, status: null } })
        : plan.start;
    }
    if (path === `/orders/${REFERENCE}/paypal/capture`) {
      return plan.capture;
    }
    return undefined;
  });
}

const refused = (reason: string): Reply => ({
  status: 409,
  body: { error: 'conflict', reason },
});

beforeEach(() => window.localStorage.clear());

describe('shopping currency', () => {
  it('starts in dinars, switches the whole shop to dollars and remembers it', async () => {
    const calls = setup({ order: order() });
    const view = renderAt('/', 'en');
    expect(await screen.findByTestId('price')).toHaveTextContent(
      /JOD\s?10\.000/,
    );
    fireEvent.change(screen.getByRole('combobox', { name: 'Currency' }), {
      target: { value: 'USD' },
    });
    await waitFor(() =>
      expect(screen.getByTestId('price')).toHaveTextContent(/\$\s?14\.10/),
    );
    expect(calls).toContain('/api/cart?currency=USD');
    view.unmount();
    renderAt('/', 'en');
    expect(await screen.findByTestId('price')).toHaveTextContent(/14\.10/);
  });
});

describe('countries', () => {
  it('offers every country once with Jordan first', () => {
    const names = countryOptions('en');
    expect(names[0]).toEqual({ code: 'JO', name: 'Jordan' });
    expect(new Set(names.map((c) => c.code)).size).toBe(COUNTRIES.length);
    expect(COUNTRIES.length).toBeGreaterThan(240);
    expect(names.some((c) => c.name === c.code)).toBe(false);
  });
});

describe('PayPal on the order page', () => {
  it('says that the payment is a test and excludes shipping, then shows a refusal', async () => {
    const calls = setup({
      order: order(),
      start: { status: 502, body: { error: 'payment_provider_unavailable' } },
    });
    renderAt(`/orders/${REFERENCE}`, 'en');
    const pay = await screen.findByRole('button', { name: /Pay .*14\.50/ });
    expect(screen.getByText(/test payment \(sandbox\)/)).toBeInTheDocument();
    expect(screen.getByText(/not international shipping/)).toBeInTheDocument();
    fireEvent.click(pay);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'could not reach PayPal',
    );
    expect(pay).toBeEnabled();
    expect(
      calls.requests.filter(
        (r) => r.method === 'POST' && r.path.endsWith('/paypal'),
      ),
    ).toHaveLength(1);
  });

  it('checks the payment with the server once after the return', async () => {
    const plan: Plan = { order: order() };
    plan.capture = {
      body: { status: 'COMPLETED', paymentStatus: 'PAID_VERIFIED' },
    };
    const calls = setup(plan);
    renderAt(`/orders/${REFERENCE}?paypal=return&token=T`, 'en');
    await waitFor(() =>
      expect(calls.some((c) => c.endsWith('/paypal/capture'))).toBe(true),
    );
    plan.order = order({ paymentStatus: 'PAID_VERIFIED' });
    expect(await screen.findByTestId('order-state')).toHaveTextContent(
      /We received your payment|reserved until/,
    );
    expect(window.location.search).toBe('');
    expect(calls.filter((c) => c.endsWith('/paypal/capture'))).toHaveLength(1);
  });

  it('never says paid because of the return address alone', async () => {
    setup({ order: order(), capture: refused('not_approved') });
    renderAt(`/orders/${REFERENCE}?paypal=return`, 'en');
    expect(await screen.findByRole('alert')).toHaveTextContent('not approved');
    expect(screen.queryByText(/We received your payment/)).toBeNull();
    expect(screen.getByRole('button', { name: /Pay / })).toBeEnabled();
  });

  it('explains a cancel without calling the server', async () => {
    const calls = setup({ order: order() });
    renderAt(`/orders/${REFERENCE}?paypal=cancel`, 'en');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'nothing was charged',
    );
    expect(calls.some((c) => c.endsWith('/capture'))).toBe(false);
  });

  it('offers no second payment while one is pending or under review', async () => {
    for (const [status, text] of [
      ['PENDING', /still reviewing/],
      ['REVIEW', /check by the finance team/],
    ] as const) {
      setup({
        order: order(),
        state: { body: { enabled: true, status } },
      });
      const view = renderAt(`/orders/${REFERENCE}`, 'en');
      expect(await screen.findByText(text)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Pay / })).toBeNull();
      view.unmount();
    }
  });

  it('stays hidden when PayPal is off, and explains an order in dinars', async () => {
    setup({
      order: order(),
      state: { body: { enabled: false, status: null } },
    });
    const off = renderAt(`/orders/${REFERENCE}`, 'en');
    await screen.findByTestId('reference');
    expect(screen.queryByTestId('paypal')).toBeNull();
    off.unmount();
    setup({ order: order({ currency: 'JOD' }) });
    renderAt(`/orders/${REFERENCE}`, 'en');
    expect(
      await screen.findByText(/orders in US dollars only/),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('paypal')).toBeNull();
  });

  it('confirms a paid order and drops the payment request from the message', async () => {
    setup({ order: order({ paymentStatus: 'PAID_VERIFIED' }) });
    renderAt(`/orders/${REFERENCE}`, 'en');
    expect(await screen.findByTestId('order-state')).toHaveTextContent(
      'We received your payment',
    );
    const text = screen.getByTestId('message-text').textContent ?? '';
    expect(text).toContain('I have paid for the products.');
    expect(text).not.toContain('payment instructions');
    expect(screen.queryByTestId('paypal')).toBeNull();
  });
});

describe('Google sign-in', () => {
  type Options = {
    client_id: string;
    nonce: string;
    callback: (response: { credential?: string }) => void;
  };

  it('signs in with the token Google returns, bound to the server nonce', async () => {
    const seen: Options[] = [];
    vi.stubGlobal('google', {
      accounts: {
        id: {
          initialize: (options: Options) => seen.push(options),
          renderButton: (parent: HTMLElement) =>
            parent.append(document.createElement('iframe')),
        },
      },
    });
    const append = vi
      .spyOn(document.head, 'append')
      .mockImplementation((node) => {
        (node as HTMLScriptElement).onload?.(new Event('load'));
      });
    const plan: Plan = {
      order: order(),
      session: null,
      googleClientId: 'client.apps.googleusercontent.com',
      google: { status: 401, body: { error: 'sign_in_failed' } },
    };
    const calls = setup(plan);
    renderAt('/sign-in?next=%2Fcart', 'en');
    await waitFor(() => expect(seen).toHaveLength(1));
    expect(append).toHaveBeenCalledTimes(1);
    expect(
      append.mock.calls.map(([node]) => (node as HTMLScriptElement).src),
    ).toEqual(['https://accounts.google.com/gsi/client']);
    expect(seen[0]).toMatchObject({
      client_id: 'client.apps.googleusercontent.com',
      nonce: 'hashed-nonce',
    });
    seen[0]?.callback({ credential: 'bad-token' });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Google sign-in did not work',
    );
    await waitFor(() => expect(seen).toHaveLength(2));
    plan.google = { body: { signedIn: true } };
    plan.session = { ...SIGNED, authStrength: 'SOCIAL', phoneVerified: false };
    seen[1]?.callback({ credential: 'good-token' });
    await waitFor(() => expect(window.location.pathname).toBe('/cart'));
    expect(
      calls.requests
        .filter((r) => r.path === '/api/auth/social/google')
        .map((r) => r.body),
    ).toEqual([
      { idToken: 'bad-token', locale: 'en' },
      { idToken: 'good-token', locale: 'en' },
    ]);
    append.mockRestore();
  });
});
