import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Cart, CartLine, Order, Session } from '../api';
import { checkoutError } from '../pages/CheckoutPage';
import { ApiRefusal } from '../api';
import { parseRoute } from '../router';
import { mockApi, renderAt, type Reply } from '../test/render';
import { FEE_NOTICE_VERSION, FINANCE_TEXT, financeMessage } from './message';

const VERIFIED: Session = {
  audience: 'CUSTOMER',
  authStrength: 'PHONE_OTP',
  phoneVerified: true,
};

const LINES: CartLine[] = [1, 2].map((i) => ({
  variantId: `00000000-0000-0000-0000-00000000000${i}`,
  productSlug: `p-${i}`,
  nameAr: `منتج ${i}`,
  nameEn: `Item ${i}`,
  attributes: { size: `s${i}` },
  quantity: i,
  unitPriceFils: 1000,
  lineTotalFils: 1000 * i,
  purchasable: true,
}));

const CART: Cart = {
  lines: LINES,
  subtotalFils: 3000,
  currency: 'JOD' as const,
  itemCount: 3,
};
const EMPTY: Cart = {
  lines: [],
  subtotalFils: 0,
  currency: 'JOD' as const,
  itemCount: 0,
};
const REFERENCE = 'ST-7F3K-9Q2M';
const NUMBER = '+962790000001';

function order(extra: Partial<Order> = {}): Order {
  return {
    reference: REFERENCE,
    status: 'OPEN',
    communicationStatus: 'ORDER_CREATED',
    paymentStatus: 'AWAITING_WALLET_INSTRUCTIONS',
    fulfillmentStatus: 'WAITING_FINANCE',
    deliveryMethod: 'PICKUP',
    destinationCountry: null,
    productsTotalFils: 3000,
    currency: 'JOD',
    items: LINES.map((l) => ({
      variantId: l.variantId,
      sku: `SKU-${l.productSlug}`,
      nameAr: l.nameAr,
      nameEn: l.nameEn,
      attributes: l.attributes,
      quantity: l.quantity,
      unitPriceFils: 1000,
      lineTotalFils: l.lineTotalFils ?? 0,
    })),
    holds: 'ACTIVE',
    holdsUntil: '2026-12-03T10:15:00.000Z',
    createdAt: '2026-12-03T10:00:00.000Z',
    ...extra,
  };
}

type Plan = {
  checkout?: (body: unknown) => Reply;
  mine?: Reply;
  linkOpened?: Reply;
  cart?: () => Cart;
};

function setup(plan: Plan = {}, session: Session | null = VERIFIED) {
  return mockApi((url, method, body) => {
    if (url.pathname === '/api/auth/session') {
      return session === null
        ? { status: 401, body: { error: 'not_signed_in' } }
        : { body: session };
    }
    if (url.pathname === '/api/cart') {
      return { body: plan.cart?.() ?? CART };
    }
    if (url.pathname === '/api/checkout' && method === 'POST') {
      return plan.checkout?.(body) ?? { status: 201, body: { order: order() } };
    }
    if (url.pathname === `/api/orders/${REFERENCE}`) {
      return (
        plan.mine ?? { body: { order: order(), financeWhatsappE164: NUMBER } }
      );
    }
    if (url.pathname === `/api/orders/${REFERENCE}/chat-link-opened`) {
      return plan.linkOpened ?? { status: 204, body: null };
    }
    return undefined;
  });
}

async function review(method: 'PICKUP' | 'DELIVERY' = 'PICKUP') {
  if (method === 'DELIVERY') {
    fireEvent.click(await screen.findByRole('radio', { name: 'Delivery' }));
    const fill = (name: string, value: string) =>
      fireEvent.change(screen.getByRole('textbox', { name }), {
        target: { value },
      });
    fill('City', ' Irbid ');
    fill('Street and house number', 'Street 7');
    fill('Building, floor and apartment (optional)', '12');
    fill('Postal code (optional)', '   ');
  }
  fireEvent.click(await screen.findByRole('button', { name: 'Review order' }));
  return screen.findByRole('button', { name: 'Confirm order' });
}

describe('confirming an order', () => {
  it('sends only the delivery choice, consent and a key for pickup, then shows the saved order and an empty cart', async () => {
    const state = { placed: false };
    const calls = setup({
      cart: () => (state.placed ? EMPTY : CART),
      checkout: () => {
        state.placed = true;
        return { status: 201, body: { order: order() } };
      },
    });
    renderAt('/checkout', 'en');
    expect(await screen.findByTestId('cart-count')).toHaveTextContent('3');
    fireEvent.click(await review());
    expect(
      await screen.findByRole('heading', { name: 'Your order is saved' }),
    ).toBeInTheDocument();
    const post = calls.requests.filter((r) => r.path === '/api/checkout');
    expect(post).toHaveLength(1);
    expect(post[0]?.method).toBe('POST');
    expect(post[0]?.body).toEqual({
      checkoutKey: expect.stringMatching(/^[A-Za-z0-9_-]{16,64}$/) as unknown,
      deliveryMethod: 'PICKUP',
      consent: true,
      currency: 'JOD',
    });
    expect(window.location.pathname).toBe(`/orders/${REFERENCE}`);
    expect(screen.getByTestId('reference')).toHaveTextContent(REFERENCE);
    await waitFor(() => expect(screen.queryByTestId('cart-count')).toBeNull());
  });

  it('sends the trimmed address and the approved fee notice version for delivery', async () => {
    const calls = setup();
    renderAt('/checkout', 'en');
    fireEvent.click(await review('DELIVERY'));
    await screen.findByRole('heading', { name: 'Your order is saved' });
    const body = calls.requests.find((r) => r.path === '/api/checkout')?.body;
    expect(body).toEqual({
      checkoutKey: expect.any(String) as unknown,
      deliveryMethod: 'DELIVERY',
      consent: true,
      currency: 'JOD',
      feeNoticeVersion: FEE_NOTICE_VERSION,
      address: {
        country: 'JO',
        city: 'Irbid',
        street: 'Street 7',
        building: '12',
      },
    });
  });

  it('never sends a second request while one is running and shows the busy state', async () => {
    let release: () => void = () => undefined;
    const wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    const calls = setup({
      checkout: () => ({ status: 201, body: { order: order() }, wait }),
    });
    renderAt('/checkout', 'en');
    const button = await review();
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('Confirming your order…')).toBeInTheDocument();
    release();
    await screen.findByRole('heading', { name: 'Your order is saved' });
    expect(
      calls.requests.filter((r) => r.path === '/api/checkout'),
    ).toHaveLength(1);
  });

  it('retries with the same key after a failure and takes a new key after a new review', async () => {
    let attempts = 0;
    const calls = setup({
      checkout: () => {
        attempts += 1;
        return attempts < 3
          ? { status: 500, body: { error: 'server' } }
          : { status: 200, body: { order: order() } };
      },
    });
    renderAt('/checkout', 'en');
    const button = await review();
    fireEvent.click(button);
    expect(
      await screen.findByText(
        'We could not confirm your order. You can try again without creating a duplicate.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('alert')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm order' }));
    await waitFor(() => expect(attempts).toBe(2));
    await screen.findByText(/could not confirm/);
    fireEvent.click(screen.getByRole('button', { name: 'Review order' }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Confirm order' }),
    );
    await screen.findByRole('heading', { name: 'Your order is saved' });
    const keys = calls.requests
      .filter((r) => r.path === '/api/checkout')
      .map((r) => (r.body as { checkoutKey: string }).checkoutKey);
    expect(keys).toHaveLength(3);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it.each([
    [
      409,
      { error: 'conflict', reason: 'insufficient_stock' },
      /no longer available/,
    ],
    [409, { error: 'conflict', reason: 'unavailable' }, /no longer available/],
    [409, { error: 'conflict', reason: 'cart_empty' }, /no longer available/],
    [
      409,
      { error: 'conflict', reason: 'open_order_limit' },
      /too many open orders/,
    ],
    [
      409,
      { error: 'conflict', reason: 'checkout_unavailable' },
      /not available right now/,
    ],
    [
      409,
      { error: 'conflict', reason: 'fee_notice_outdated' },
      /fee notice has changed/,
    ],
    [401, { error: 'not_signed_in' }, /session has ended/],
    [403, { error: 'phone_not_verified' }, /Verify your phone number before/],
  ])('explains a refusal (%i %j)', async (status, body, text) => {
    setup({ checkout: () => ({ status, body }) });
    renderAt('/checkout', 'en');
    fireEvent.click(await review());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(text);
    expect(window.location.pathname).toBe('/checkout');
    if (status === 409 && /no longer available/.test(String(text))) {
      expect(
        within(alert).getByRole('link', { name: 'Shopping cart' }),
      ).toHaveAttribute('href', '/cart');
    }
    expect(screen.getByRole('button', { name: 'Confirm order' })).toBeEnabled();
  });

  it('maps every refusal to a text', () => {
    expect(checkoutError(new Error('x'))).toBe('checkout.error.generic');
    expect(checkoutError(new ApiRefusal(409, 'conflict', 'nope'))).toBe(
      'checkout.error.generic',
    );
    expect(checkoutError(new ApiRefusal(403, 'forbidden'))).toBe(
      'checkout.error.generic',
    );
    expect(
      checkoutError(new ApiRefusal(409, 'conflict', 'insufficient_stock')),
    ).toBe('checkout.error.stock');
  });
});

describe('the saved order page', () => {
  it('shows the reference, the hold time and the message with the real reference', async () => {
    setup();
    renderAt(`/orders/${REFERENCE}`, 'en');
    expect(await screen.findByTestId('reference')).toHaveTextContent(REFERENCE);
    expect(
      screen.getByText(/saved and the finance team can see it/),
    ).toBeInTheDocument();
    expect(screen.getByTestId('order-state')).toHaveTextContent(
      /reserved until \d{2}:\d{2}/,
    );
    const text = screen.getByTestId('message-text').textContent ?? '';
    expect(text).toBe(
      financeMessage({
        locale: 'en',
        reference: REFERENCE,
        lines: LINES,
        totalFils: 3000,
        currency: 'JOD',
        country: null,
        method: 'PICKUP',
      }),
    );
    expect(text).toContain(`Order reference: ${REFERENCE}`);
    expect(text).toContain('Item 1 (s1) × 1');
    expect(text).not.toContain('SKU-');
  });

  it('opens WhatsApp with the exact ready message, records the open, then offers a retry', async () => {
    const calls = setup();
    const open = vi.fn();
    vi.stubGlobal('open', open);
    renderAt(`/orders/${REFERENCE}`, 'en');
    const link = await screen.findByRole('link', {
      name: 'Open WhatsApp and send the message',
    });
    const text = screen.getByTestId('message-text').textContent ?? '';
    expect(link).toHaveAttribute(
      'href',
      `https://wa.me/962790000001?text=${encodeURIComponent(text)}`,
    );
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.queryByRole('button', { name: /Open it again/ })).toBeNull();
    link.addEventListener('click', (e) => e.preventDefault());
    fireEvent.click(link);
    const retry = await screen.findByRole('button', {
      name: 'WhatsApp did not open? Open it again',
    });
    await waitFor(() =>
      expect(
        calls.requests.filter((r) => r.path.endsWith('/chat-link-opened')),
      ).toHaveLength(1),
    );
    fireEvent.click(retry);
    expect(open).toHaveBeenCalledWith(
      link.getAttribute('href'),
      '_blank',
      'noopener,noreferrer',
    );
    await waitFor(() =>
      expect(
        calls.requests.filter((r) => r.path.endsWith('/chat-link-opened')),
      ).toHaveLength(2),
    );
  });

  it('still works when recording the open fails', async () => {
    setup({ linkOpened: { status: 500, body: { error: 'server' } } });
    renderAt(`/orders/${REFERENCE}`, 'en');
    const link = await screen.findByRole('link', {
      name: 'Open WhatsApp and send the message',
    });
    link.addEventListener('click', (e) => e.preventDefault());
    fireEvent.click(link);
    expect(
      await screen.findByRole('button', { name: /Open it again/ }),
    ).toBeInTheDocument();
  });

  it('says so when Finance has no usable number, keeping the saved order', async () => {
    for (const number of [null, 'not-a-number']) {
      setup({
        mine: { body: { order: order(), financeWhatsappE164: number } },
      });
      const view = renderAt(`/orders/${REFERENCE}`, 'en');
      expect(
        await screen.findByText(/number is not available right now/),
      ).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /Open WhatsApp/ })).toBeNull();
      expect(screen.getByTestId('message-text')).toBeInTheDocument();
      view.unmount();
    }
  });

  it('shows the received, released and delivery states', async () => {
    setup({
      mine: {
        body: {
          order: order({ communicationStatus: 'MESSAGE_MANUALLY_CONFIRMED' }),
          financeWhatsappE164: NUMBER,
        },
      },
    });
    const first = renderAt(`/orders/${REFERENCE}`, 'en');
    expect(await screen.findByTestId('order-state')).toHaveTextContent(
      'The finance team received your message',
    );
    first.unmount();
    setup({
      mine: {
        body: {
          order: order({ holds: 'RELEASED', holdsUntil: null }),
          financeWhatsappE164: NUMBER,
        },
      },
    });
    const second = renderAt(`/orders/${REFERENCE}`, 'en');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The reservation ended',
    );
    second.unmount();
    setup({
      mine: {
        body: {
          order: order({
            deliveryMethod: 'DELIVERY',
            destinationCountry: 'JO',
            holds: 'NONE',
            holdsUntil: null,
          }),
          financeWhatsappE164: NUMBER,
        },
      },
    });
    renderAt(`/orders/${REFERENCE}`, 'en');
    expect(
      await screen.findByText(/share your map location/),
    ).toBeInTheDocument();
    expect(screen.getByTestId('message-text').textContent).toContain(
      FINANCE_TEXT.en.fee,
    );
    expect(screen.queryByTestId('order-state')).toBeNull();
  });

  it('asks to sign in, handles a missing order and a failed load, and speaks Arabic', async () => {
    setup({}, null);
    const anon = renderAt(`/orders/${REFERENCE}`, 'en');
    expect(
      await screen.findByRole('link', { name: 'Sign in' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Sign in to see your order.')).toBeInTheDocument();
    expect(
      screen
        .getAllByRole('link', { name: 'Sign in' })
        .some(
          (l) =>
            l.getAttribute('href') ===
            `/sign-in?next=${encodeURIComponent(`/orders/${REFERENCE}`)}`,
        ),
    ).toBe(true);
    anon.unmount();
    setup({ mine: { status: 404, body: { error: 'not_found' } } });
    const missing = renderAt(`/orders/${REFERENCE}`, 'en');
    expect(
      await screen.findByRole('heading', { level: 1 }),
    ).not.toHaveTextContent('Your order is saved');
    missing.unmount();
    setup({ mine: { status: 500, body: { error: 'server' } } });
    const broken = renderAt(`/orders/${REFERENCE}`, 'en');
    expect(
      await screen.findByText('The order could not be loaded.'),
    ).toBeInTheDocument();
    broken.unmount();
    setup();
    renderAt(`/orders/${REFERENCE}`, 'ar');
    expect(
      await screen.findByRole('heading', { name: 'تم حفظ طلبك' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('reference')).toHaveAttribute('dir', 'ltr');
    expect(screen.getByTestId('message-text').textContent).toContain(
      FINANCE_TEXT.ar.greeting,
    );
  });

  it('only accepts references made of the database alphabet', () => {
    expect(parseRoute(`/orders/${REFERENCE}`, '')).toEqual({
      name: 'order',
      reference: REFERENCE,
    });
    for (const path of [
      '/orders/ST-7F3K-9Q2I',
      '/orders/ST-7F3K-9Q2O',
      '/orders/ST-7F3K-9Q2U',
      '/orders/ST-7F3K-9Q2L',
      '/orders/st-7f3k-9q2m',
      '/orders/ST-7F3K-9Q2',
      '/orders/ST-7F3K-9Q2MX',
      '/orders/ST-7F3K-9Q2M/x',
      '/orders/',
      '/orders',
    ]) {
      expect(parseRoute(path, '').name).toBe('notFound');
    }
  });

  it('ignores a malformed reference in the address', async () => {
    setup();
    renderAt('/orders/ST-0000-0000', 'en');
    expect(
      await screen.findByRole('heading', { level: 1 }),
    ).not.toHaveTextContent('Your order is saved');
    expect(screen.queryByTestId('reference')).toBeNull();
  });
});
