import { fireEvent, screen, within } from '@testing-library/react';
import type { Cart, CartLine, Session } from '../api';
import { addressProblems } from '../pages/CheckoutPage';
import { mockApi, renderAt } from '../test/render';
import {
  FEE_NOTICE_VERSION,
  FINANCE_TEXT,
  financeMessage,
  whatsappHref,
} from './message';

function line(i: number, extra: Partial<CartLine> = {}): CartLine {
  return {
    variantId: `00000000-0000-0000-0000-00000000000${i}`,
    productSlug: `p-${i}`,
    nameAr: `منتج ${i}`,
    nameEn: `Item ${i}`,
    attributes: { size: `s${i}` },
    quantity: i,
    unitPriceFils: 1000,
    lineTotalFils: 1000 * i,
    purchasable: true,
    ...extra,
  };
}

const SEVEN = [1, 2, 3, 4, 5, 6, 7].map((i) => line(i));

describe('finance WhatsApp message', () => {
  it('lists the first five items, then the rest as a count, with the products total', () => {
    const text = financeMessage({
      locale: 'en',
      reference: 'K7Q-4PM',
      lines: [
        ...SEVEN,
        line(8, {
          purchasable: false,
          unitPriceFils: null,
          lineTotalFils: null,
        }),
      ],
      totalFils: 28000,
      currency: 'JOD',
      country: null,
      method: 'PICKUP',
    });
    expect(text.split('\n')).toEqual([
      FINANCE_TEXT.en.greeting,
      'Order reference: K7Q-4PM',
      'Items:',
      '- Item 1 (s1) × 1',
      '- Item 2 (s2) × 2',
      '- Item 3 (s3) × 3',
      '- Item 4 (s4) × 4',
      '- Item 5 (s5) × 5',
      '- and 2 more',
      expect.stringMatching(/^Products total: JOD\s?28\.000$/),
      FINANCE_TEXT.en.pickup,
      FINANCE_TEXT.en.closing,
    ]);
    expect(text).not.toContain('0000-');
    expect(text).not.toContain('Item 8');
  });

  it('adds the fee notice only for delivery, in the chosen language', () => {
    const ar = financeMessage({
      locale: 'ar',
      reference: 'R',
      lines: [line(1)],
      totalFils: 1000,
      currency: 'JOD',
      country: 'JO',
      method: 'DELIVERY',
    });
    expect(ar).toContain('طريقة الاستلام: توصيل إلى الأردن');
    expect(ar).toContain(FINANCE_TEXT.ar.fee);
    expect(ar).toContain('منتج 1 (s1) × 1');
    expect(ar).not.toMatch(/[٠-٩]/);
    const pickup = financeMessage({
      locale: 'ar',
      reference: 'R',
      lines: [line(1)],
      totalFils: 1000,
      currency: 'JOD',
      country: null,
      method: 'PICKUP',
    });
    expect(pickup).not.toContain(FINANCE_TEXT.ar.fee);
  });

  it('states dollars, the country and the shipping notice for an order abroad', () => {
    const text = financeMessage({
      locale: 'en',
      reference: 'R',
      lines: [line(1)],
      totalFils: 1450,
      currency: 'USD',
      country: 'BR',
      method: 'DELIVERY',
    });
    expect(text).toMatch(/Products total: \D*14\.50/);
    expect(text).toContain('Fulfilment: delivery to Brazil');
    expect(text).toContain(FINANCE_TEXT.en.shipping);
    expect(text).not.toContain(FINANCE_TEXT.en.fee);
  });

  it('builds a wa.me link only for a valid number', () => {
    expect(whatsappHref('+962790000000', 'a b&c\nد')).toBe(
      `https://wa.me/962790000000?text=${encodeURIComponent('a b&c\nد')}`,
    );
    for (const bad of [
      '962790000000',
      '+0123',
      '+9627',
      '',
      'javascript:alert(1)',
    ]) {
      expect(whatsappHref(bad, 'x')).toBeNull();
    }
  });
});

describe('approved wording', () => {
  it('uses the owner-approved fee notice and closing line', () => {
    expect(FEE_NOTICE_VERSION).toBe('world-2026-12-29');
    expect(FINANCE_TEXT.ar.fee).toBe(
      'يُضاف رسم توصيل رمزي تحدده شركة التوصيل وتحصّله منك عند الاستلام، وهو غير مشمول في مبلغ التحويل.',
    );
    expect(FINANCE_TEXT.en.fee).toBe(
      'A symbolic delivery fee, set by the delivery company, is collected by them on receipt. It is not included in the transfer amount.',
    );
    expect(FINANCE_TEXT.ar.closing).toBe('أرجو تزويدي بتعليمات الدفع.');
    expect(FINANCE_TEXT.en.closing).toBe(
      'Please send me the payment instructions.',
    );
  });

  it('shortens long item names to 60 characters', () => {
    const long = line(1, { nameEn: 'X'.repeat(80), attributes: {} });
    const text = financeMessage({
      locale: 'en',
      reference: 'R',
      lines: [long],
      totalFils: 1000,
      currency: 'JOD',
      country: null,
      method: 'PICKUP',
    });
    expect(text).toContain(`- ${'X'.repeat(59)}… × 1`);
  });
});

describe('address checks', () => {
  it('requires the country, city and street and limits lengths', () => {
    const empty = {
      country: 'JO',
      city: '',
      region: '',
      street: '',
      building: '',
      postalCode: '',
      notes: '',
    };
    expect(addressProblems(empty)).toEqual({
      city: 'checkout.required',
      street: 'checkout.required',
    });
    expect(
      addressProblems({
        ...empty,
        city: 'Irbid',
        street: '  ',
        notes: 'x'.repeat(201),
      }),
    ).toEqual({ street: 'checkout.required', notes: 'checkout.tooLong' });
  });
});

function setup(
  session: Session | null,
  lines: CartLine[] = [line(1), line(2)],
) {
  const cart: Cart = {
    lines,
    subtotalFils: lines.reduce((s, l) => s + (l.lineTotalFils ?? 0), 0),
    currency: 'JOD' as const,
    itemCount: lines.reduce((s, l) => s + (l.purchasable ? l.quantity : 0), 0),
  };
  return mockApi((url) => {
    if (url.pathname === '/api/auth/session') {
      return session === null
        ? { status: 401, body: { error: 'not_signed_in' } }
        : { body: session };
    }
    if (url.pathname === '/api/cart') {
      return { body: cart };
    }
    return undefined;
  });
}

const VERIFIED: Session = {
  audience: 'CUSTOMER',
  authStrength: 'PHONE_OTP',
  phoneVerified: true,
};

describe('checkout page', () => {
  it('asks to sign in or verify the phone first', async () => {
    setup(null);
    renderAt('/checkout', 'en');
    expect(
      await screen.findByText(
        'Sign in and verify your phone number to continue.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Sign in and verify your phone number to continue.'),
    ).toBeInTheDocument();
    expect(
      screen
        .getAllByRole('link', { name: 'Sign in' })
        .some((l) => l.getAttribute('href') === '/sign-in?next=%2Fcheckout'),
    ).toBe(true);
  });

  it('sends an unverified customer to phone verification', async () => {
    setup({ ...VERIFIED, authStrength: 'SOCIAL', phoneVerified: false });
    renderAt('/checkout', 'en');
    expect(
      await screen.findByRole('link', { name: 'Verify your phone number' }),
    ).toHaveAttribute('href', '/verify-phone?next=%2Fcheckout');
  });

  it('reviews a pickup order without an address or fee notice', async () => {
    setup(VERIFIED);
    renderAt('/checkout', 'en');
    expect(
      await screen.findByRole('radio', { name: 'Office pickup' }),
    ).toBeChecked();
    expect(screen.getByText(/sales team will contact you/)).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'City' })).toBeNull();
    expect(screen.queryByText(FINANCE_TEXT.en.fee)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Review order' }));
    const preview = await screen.findByTestId('message-preview');
    expect(preview.textContent).toContain(FINANCE_TEXT.en.pickup);
    expect(preview.textContent).toContain(
      'Order reference: [added on confirmation]',
    );
    expect(preview.textContent).not.toContain(FINANCE_TEXT.en.fee);
    expect(screen.getByRole('button', { name: 'Confirm order' })).toBeEnabled();
  });

  it('requires the address for delivery and keeps it out of the message and storage', async () => {
    setup(VERIFIED);
    renderAt('/checkout', 'en');
    fireEvent.click(await screen.findByRole('radio', { name: 'Delivery' }));
    const fee = screen.getByRole('region', { name: 'Delivery fee' });
    expect(within(fee).getByText(FINANCE_TEXT.en.fee)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Review order' }));
    const city = screen.getByRole('textbox', { name: 'City' });
    expect(city).toHaveAttribute('aria-invalid', 'true');
    expect(city).toHaveAccessibleDescription('This field is required.');
    const errors = screen.getAllByTestId('field-error');
    expect(errors).toHaveLength(2);
    for (const error of errors) {
      expect(error).toHaveClass('text-coral');
      expect(error).toHaveTextContent('⚠');
    }
    expect(
      screen.getByRole('textbox', { name: 'Postal code (optional)' }),
    ).toHaveAttribute('aria-invalid', 'false');
    expect(screen.queryByTestId('message-preview')).toBeNull();
    const fill = (name: string, value: string) =>
      fireEvent.change(screen.getByRole('textbox', { name }), {
        target: { value },
      });
    fill('City', 'Irbid');
    fill('Street and house number', 'Secret Street 77');
    fireEvent.click(screen.getByRole('button', { name: 'Review order' }));
    const preview = await screen.findByTestId('message-preview');
    expect(city).toHaveAttribute('aria-invalid', 'false');
    expect(screen.queryByTestId('field-error')).toBeNull();
    expect(preview.textContent).toContain('Fulfilment: delivery to Jordan');
    expect(preview.textContent).toContain(FINANCE_TEXT.en.fee);
    expect(preview.textContent).not.toContain('Secret Street');
    expect(preview.textContent).not.toContain('Irbid');
    const stored: string[] = [];
    for (const store of [window.localStorage, window.sessionStorage]) {
      for (let k = 0; k < store.length; k += 1) {
        const key = store.key(k) ?? '';
        stored.push(`${key}=${store.getItem(key) ?? ''}`);
      }
    }
    expect(stored.join('\n')).not.toContain('Secret Street');
  });

  it('shows the cart link when nothing is for sale', async () => {
    setup(VERIFIED, [
      line(1, { purchasable: false, unitPriceFils: null, lineTotalFils: null }),
    ]);
    renderAt('/checkout', 'en');
    expect(await screen.findByText('Your cart is empty.')).toBeInTheDocument();
  });
});
